'use strict';

// 本地可露希尔语音（GPT-SoVITS）
// 桌宠不直接跑模型，而是连本机 127.0.0.1 的语音服务；
// 服务按需拉起，模型只在服务里加载一次，关掉桌宠不一定要关服务。

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { spawn } = require('child_process');

const CACHE_DIR = path.join(os.tmpdir(), 'closure-voice');
const LOG_DIR = path.join(os.tmpdir(), 'closure-voice-log');
try { fs.mkdirSync(CACHE_DIR, { recursive: true }); } catch (_) {}
try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (_) {}

let child = null;
let spawning = false;

function defaults() {
  return {
    root: '',
    python: '',
    port: 9880,
    ref: '',
    refText: '',
    autoStart: false,
  };
}

function req(method, urlPath, body, timeout) {
  const opt = { host: '127.0.0.1', port: urlPath.port, path: urlPath.path, method, timeout };
  if (body) {
    // 不给长度的话会走 chunked，Python 那边读不到内容
    opt.headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
    };
  }
  return new Promise((resolve, reject) => {
    const r = http.request(opt, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

async function health(g) {
  const c = Object.assign(defaults(), g || {});
  try {
    const r = await req('GET', { port: c.port, path: '/health' }, null, 2500);
    const j = JSON.parse(r.body.toString('utf8'));
    return { ok: !!j.ok, ready: !!j.ready, msg: j.msg || '' };
  } catch (e) {
    return { ok: false, ready: false, msg: 'offline' };
  }
}

// 拉起服务进程；已经在跑就不重复拉
function ensure(g) {
  const c = Object.assign(defaults(), g || {});
  if (child && !child.killed) return true;
  if (spawning) return true;
  if (!c.python || !fs.existsSync(c.python)) return false;
  if (!c.root || !fs.existsSync(path.join(c.root, 'gsv_server.py'))) return false;
  if (!c.autoStart) return false;

  const out = fs.openSync(path.join(LOG_DIR, 'server.log'), 'a');
  const env = Object.assign({}, process.env, {
    PYTHONPATH: c.root + ';' + path.join(c.root, 'GPT_SoVITS'),
    _CUDA_VISIBLE_DEVICES: '0',
    PYTHONIOENCODING: 'utf-8',
  });
  // 这台机器的 PATH 有时缺 System32，子进程会找不到基础 DLL
  if (!/Windows\\System32/i.test(env.PATH || '')) {
    env.PATH = 'C:\\Windows\\System32;' + (env.PATH || '');
  }

  // python.exe 是控制台程序，detached 时 windowsHide 不生效，会闪黑窗；
  // 优先换同目录的 pythonw.exe（无控制台），没有才退回 python.exe
  let exe = c.python;
  const pyw = path.join(path.dirname(c.python), 'pythonw.exe');
  if (process.platform === 'win32' && fs.existsSync(pyw)) exe = pyw;

  spawning = true;
  try {
    child = spawn(exe, ['-s', 'gsv_server.py', '--port', String(c.port)], {
      cwd: c.root,
      env,
      detached: true,
      stdio: ['ignore', out, out],
      windowsHide: true,
    });
    child.unref();
    child.on('exit', () => { child = null; spawning = false; });
    child.on('error', () => { child = null; spawning = false; });
  } catch (_) {
    child = null;
    spawning = false;
    return false;
  } finally {
    setTimeout(() => { spawning = false; }, 1000);
  }
  return true;
}

function cacheKey(text, speed, ref) {
  return crypto.createHash('md5').update([text, speed, ref].join('|')).digest('hex');
}

function trimCache() {
  try {
    const files = fs.readdirSync(CACHE_DIR)
      .filter((f) => f.endsWith('.wav'))
      .map((f) => {
        const p = path.join(CACHE_DIR, f);
        return { p, t: fs.statSync(p).mtimeMs };
      })
      .sort((a, b) => a.t - b.t);
    if (files.length > 400) {
      for (const f of files.slice(0, files.length - 200)) { try { fs.unlinkSync(f.p); } catch (_) {} }
    }
  } catch (_) {}
}

/**
 * 合成一句，返回 wav Buffer
 * @param {string} text
 * @param {object} g gsv 配置
 */
async function synth(text, g) {
  const c = Object.assign(defaults(), g || {});
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const speed = Number(c.speed || 1.0);

  const file = path.join(CACHE_DIR, cacheKey(clean, speed, c.ref) + '.wav');
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > 2048) return fs.readFileSync(file);
  } catch (_) {}

  const body = Buffer.from(JSON.stringify({
    text: clean,
    speed,
    ref: c.ref,
    refText: c.refText,
  }), 'utf8');

  const r = await req('POST', { port: c.port, path: '/tts' }, body, 120000);
  if (r.status !== 200) {
    let msg = 'http ' + r.status;
    try { msg = JSON.parse(r.body.toString('utf8')).msg || msg; } catch (_) {}
    const err = new Error(msg);
    err.code = r.status;
    throw err;
  }
  try { fs.writeFileSync(file, r.body); } catch (_) {}
  trimCache();
  return r.body;
}

module.exports = { synth, health, ensure, defaults, CACHE_DIR, LOG_DIR };