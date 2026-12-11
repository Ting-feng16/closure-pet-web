// 对比两个版本目录，生成增量补丁包
// 用法: node tools/make-patch.js <oldDir> <newDir> <outZip>
// 输出: {"changed":[..],"deleted":[..],"bytes":1234}
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { walk, createZip } = require('../lib/zip');
const { makeDiff } = require('../lib/diff');

// 大于这个体积、且旧版本有同名文件的，尝试二进制差分
const DIFF_MIN = 4 * 1024 * 1024;
// 补丁得小于原文件的这个比例才划算，否则直接放原文件
const DIFF_RATIO = 0.6;

// 运行时产物不参与比对
const SKIP = [/^debug\.log$/i, /^crash\.log$/i, /^launcher\.log$/i, /^last-update\.txt$/i, /^hotkey\.txt$/i, /\.tmp$/i];

function keep(rel) {
  const name = path.basename(rel);
  return !SKIP.some((re) => re.test(name));
}

function hashFile(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(p);
    s.on('data', (d) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

async function hashDir(dir) {
  const map = {};
  const files = walk(dir);
  for (const [rel, abs] of Object.entries(files)) {
    if (!keep(rel)) continue;
    map[rel] = { abs, hash: await hashFile(abs), size: fs.statSync(abs).size };
  }
  return map;
}

(async () => {
  const [oldDir, newDir, outZip] = process.argv.slice(2);
  if (!oldDir || !newDir || !outZip) {
    console.error('用法: node tools/make-patch.js <oldDir> <newDir> <outZip>');
    process.exit(2);
  }

  const t0 = Date.now();
  const oldMap = await hashDir(oldDir);
  const newMap = await hashDir(newDir);

  const changed = [];
  for (const [rel, info] of Object.entries(newMap)) {
    const o = oldMap[rel];
    if (!o || o.hash !== info.hash) changed.push(rel);
  }
  const deleted = Object.keys(oldMap).filter((rel) => !newMap[rel]);

  const files = [];
  const diffs = [];
  for (const rel of changed) {
    const info = newMap[rel];
    const oldInfo = oldMap[rel];
    let usedDiff = false;

    // 大文件且旧版存在：先试二进制差分
    if (oldInfo && info.size >= DIFF_MIN) {
      try {
        const oldBuf = fs.readFileSync(oldInfo.abs);
        const newBuf = fs.readFileSync(info.abs);
        const d = makeDiff(oldBuf, newBuf);
        if (d.length < info.size * DIFF_RATIO) {
          files.push({ name: rel + '.cpd', data: d });
          diffs.push({ file: rel, size: info.size, diff: d.length });
          usedDiff = true;
        }
      } catch (e) {
        console.error('差分失败，改放整文件:', rel, e.message);
      }
    }

    if (!usedDiff) files.push({ name: rel, data: fs.readFileSync(info.abs) });
  }
  if (deleted.length) {
    files.push({ name: '_delete.txt', data: Buffer.from(deleted.join('\n'), 'utf8') });
  }

  if (!files.length) {
    console.log(JSON.stringify({ changed: [], deleted: [], bytes: 0, note: '两个版本完全一致' }));
    return;
  }

  const buf = createZip(files);
  fs.mkdirSync(path.dirname(path.resolve(outZip)), { recursive: true });
  fs.writeFileSync(outZip, buf);

  console.log(JSON.stringify({
    changed,
    deleted,
    diffs,
    bytes: buf.length,
    changedCount: changed.length,
    deletedCount: deleted.length,
    oldCount: Object.keys(oldMap).length,
    newCount: Object.keys(newMap).length,
    sec: Math.round((Date.now() - t0) / 100) / 10,
  }));
})().catch((e) => {
  console.error('失败:', e.message);
  process.exit(1);
});