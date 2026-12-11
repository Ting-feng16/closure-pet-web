// 把 发布页文案.txt 里改过的内容按编号写回 build/copy-template.html，生成新的 docs/index.html
// 用法：node tools/apply-copy.js            直接写回 docs/index.html
//       node tools/apply-copy.js --dry      只生成 build/copy-roundtrip.html 供比对
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const dry = process.argv.includes('--dry');

const tpl = fs.readFileSync(path.join(root, 'build', 'copy-template.html'), 'utf8');
const txt = fs.readFileSync(path.join(root, '发布页文案.txt'), 'utf8').replace(/^\uFEFF/, '');

const map = new Map();
for (const line of txt.split(/\r?\n/)) {
  const m = line.match(/^\[(\d+)\]\s?([\s\S]*)$/);
  if (m) map.set(Number(m[1]), m[2]);
}
if (!map.size) {
  console.error('没读到任何 [编号] 行，先跑 tools\\extract-copy.js');
  process.exit(1);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let hit = 0, miss = 0;
const out = tpl.replace(/@@T(\d+)@@/g, (m, id) => {
  const v = map.get(Number(id));
  if (v === undefined) { miss++; return m; }
  hit++;
  return esc(v.trim());
});

const target = dry
  ? path.join(root, 'build', 'copy-roundtrip.html')
  : path.join(root, 'docs', 'index.html');
fs.writeFileSync(target, out, 'utf8');
console.log(`写入 ${path.relative(root, target)} | 替换 ${hit} 处 | 未匹配 ${miss} 处 | 清单共 ${map.size} 条`);