// 更新器核心：通道清单 / 增量选择 / 下载 / 解压 / 写待安装标记
// 设计原则：主程序只负责"准备好文件"，真正的覆盖动作交给启动器（主程序运行时无法覆盖自身）
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { extractZip, walk } = require('./zip');
const { applyDiff } = require('./diff');

const CHANNELS = ['stable', 'beta', 'dev'];

const CHANNEL_NAMES = {
  stable: '正式版',
  beta: '测试版',
  dev: '内测版',
};

const DEFAULT_BASE = 'https://ting-feng16.github.io/closure-pet-web/channels/';

function normalizeChannel(ch) {
  return CHANNELS.includes(ch) ? ch : 'stable';
}

function cmpVer(a, b) {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function channelUrl(channel, base) {
  const b = String(base || DEFAULT_BASE).replace(/\/+$/, '') + '/';
  return b + normalizeChannel(channel) + '.json';
}

// 拉通道清单。失败时回退到随包的 version.json（离线也能知道有没有新版）
async function fetchChannel({ channel, base, localJsonPath, timeout = 8000 }) {
  const ch = normalizeChannel(channel);
  let remote = null;
  try {
    const r = await fetch(channelUrl(ch, base), {
      signal: AbortSignal.timeout(timeout),
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (r.ok) remote = await r.json();
  } catch (_) {}

  if (remote && remote.latest) {
    return {
      ok: true,
      source: 'remote',
      channel: ch,
      latest: String(remote.latest),
      date: remote.date || '',
      notes: remote.notes || '',
      min: remote.min || '0.0.0',
      full: remote.full || null,
      patches: Array.isArray(remote.patches) ? remote.patches : [],
    };
  }

  // 离线兜底
  if (localJsonPath && fs.existsSync(localJsonPath)) {
    try {
      const j = JSON.parse(fs.readFileSync(localJsonPath, 'utf8').replace(/^\uFEFF/, ''));
      if (j && j.latest) {
        return {
          ok: true,
          source: 'local',
          channel: ch,
          latest: String(j.latest),
          date: j.date || '',
          notes: j.notes || '',
          min: j.min || '0.0.0',
          full: j.full || null,
          patches: [],
        };
      }
    } catch (_) {}
  }
  return { ok: false, source: 'none', channel: ch };
}

// 给定当前版本，决定用增量还是完整包
function planUpdate(info, currentVersion) {
  if (!info || !info.ok) return null;
  if (cmpVer(info.latest, currentVersion) <= 0) return null;

  const toNew = info.patches.find((p) => p && String(p.from) === String(currentVersion) && p.url);
  // 版本低于 min 或找不到对应增量，就只能整包
  const tooOld = cmpVer(currentVersion, info.min || '0.0.0') < 0;

  if (toNew && !tooOld) {
    return {
      mode: 'patch',
      version: info.latest,
      from: currentVersion,
      url: toNew.url,
      size: Number(toNew.size) || 0,
      notes: info.notes,
      date: info.date,
      channel: info.channel,
    };
  }
  if (info.full && info.full.url) {
    return {
      mode: 'full',
      version: info.latest,
      from: currentVersion,
      url: info.full.url,
      size: Number(info.full.size) || 0,
      notes: info.notes,
      date: info.date,
      channel: info.channel,
      reason: tooOld ? '版本跨度太大' : '没有对应的增量包',
    };
  }
  return null;
}

// 下载到文件，onProgress(已下载, 总大小)
async function download(url, destPath, onProgress, { timeoutMs = 120000 } = {}) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);

  try {
    const res = await fetch(url, { signal: ac.signal, redirect: 'follow' });
    if (!res.ok) throw new Error('下载失败 HTTP ' + res.status);
    const total = Number(res.headers.get('content-length')) || 0;
    let got = 0;
    let lastTick = 0;

    const body = Readable.fromWeb(res.body);
    body.on('data', (c) => {
      got += c.length;
      const now = Date.now();
      if (onProgress && now - lastTick > 80) {
        lastTick = now;
        try { onProgress(got, total); } catch (_) {}
      }
    });

    await pipeline(body, fs.createWriteStream(destPath));
    if (onProgress) { try { onProgress(got, total || got); } catch (_) {} }
    return { bytes: got, total: total || got };
  } catch (e) {
    try { fs.unlinkSync(destPath); } catch (_) {}
    if (e.name === 'AbortError') throw new Error('下载超时，换个网络再试');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// 把 .cpd 差分补丁还原成真实文件（需要本地旧文件当底子）
function expandDiffs(root, appDir) {
  const files = walk(root);
  const cpd = Object.keys(files).filter((k) => k.toLowerCase().endsWith('.cpd'));
  if (!cpd.length) return 0;

  for (const rel of cpd) {
    const target = rel.slice(0, -4);
    const oldAbs = path.join(appDir, ...target.split('/'));
    if (!fs.existsSync(oldAbs)) {
      throw new Error(`本地缺少 ${target}，没法打补丁。请在发布页下载完整包覆盖安装。`);
    }
    const diffAbs = files[rel];
    let next;
    try {
      next = applyDiff(fs.readFileSync(oldAbs), fs.readFileSync(diffAbs));
    } catch (e) {
      throw new Error(`${target} 补丁应用失败（${e.message}）。请在发布页下载完整包覆盖安装。`);
    }
    const outAbs = path.join(root, ...target.split('/'));
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, next);
    try { fs.unlinkSync(diffAbs); } catch (_) {}
  }
  return cpd.length;
}

// 完整包里通常套了一层目录，解压后把内容提上来
function flattenStaging(staging) {
  let root = staging;
  for (let depth = 0; depth < 2; depth++) {
    const ents = fs.readdirSync(root, { withFileTypes: true });
    if (ents.length === 1 && ents[0].isDirectory()) {
      root = path.join(root, ents[0].name);
    } else break;
  }
  return root;
}

// 把 staging 准备成"相对程序根目录的覆盖集"
function collectStaging(staging) {
  const files = {};
  const root = flattenStaging(staging);
  Object.assign(files, walk(root));
  return { root, files };
}

/**
 * 完整流程：下载 -> 解压到 staging -> 写 pending.json
 * 返回 { mode, version, fileCount, bytes }
 */
async function prepareUpdate({
  plan, dataDir, appDir, onProgress = () => {},
}) {
  if (!plan) throw new Error('没有可用的更新方案');

  const updDir = path.join(dataDir, 'update');
  const dlDir = path.join(updDir, 'download');
  const staging = path.join(updDir, 'staging');

  // 清掉上一次的残留
  for (const d of [dlDir, staging]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {}
  }
  fs.mkdirSync(dlDir, { recursive: true });
  fs.mkdirSync(staging, { recursive: true });

  const zipPath = path.join(dlDir, 'update.zip');
  onProgress({ phase: 'download', got: 0, total: plan.size });

  await download(plan.url, zipPath, (got, total) => {
    onProgress({ phase: 'download', got, total });
  });

  onProgress({ phase: 'extract', got: 0, total: 0 });

  // 解压（完整包可能套层目录，extract 到 staging 后再拍平）
  extractZip(zipPath, staging);
  const root = flattenStaging(staging);

  // 大文件走的是二进制差分，这里用本地旧文件还原
  const diffCount = appDir ? expandDiffs(root, appDir) : 0;

  // 待删除清单：增量包里带的 _delete.txt
  let delList = [];
  const delFile = path.join(root, '_delete.txt');
  if (fs.existsSync(delFile)) {
    delList = fs.readFileSync(delFile, 'utf8')
      .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    try { fs.unlinkSync(delFile); } catch (_) {}
  }

  const files = walk(root);

  const pending = [
    'version=' + plan.version,
    'from=' + plan.from,
    'mode=' + plan.mode,
    'time=' + new Date().toISOString(),
    ...delList.map((d) => 'delete=' + d.replace(/\\/g, '/')),
    'root=' + path.relative(staging, root).replace(/\\/g, '/'),
  ].join('\n') + '\n';

  fs.writeFileSync(path.join(updDir, 'pending.txt'), pending, 'utf8');

  return {
    mode: plan.mode,
    version: plan.version,
    from: plan.from,
    fileCount: Object.keys(files).length,
    diffCount,
    bytes: plan.size,
    staging,
  };
}

// 清掉更新残留（用户取消或安装完成后）
function cleanUpdate(dataDir) {
  const updDir = path.join(dataDir, 'update');
  try { fs.rmSync(updDir, { recursive: true, force: true }); } catch (_) {}
}

function pendingPath(dataDir) {
  return path.join(dataDir, 'update', 'pending.txt');
}

function hasPending(dataDir) {
  return fs.existsSync(pendingPath(dataDir));
}

module.exports = {
  CHANNELS, CHANNEL_NAMES, normalizeChannel, channelUrl, cmpVer,
  fetchChannel, planUpdate, download, prepareUpdate, cleanUpdate,
  hasPending, pendingPath, flattenStaging, collectStaging,
};