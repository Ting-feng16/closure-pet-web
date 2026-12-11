'use strict';

// 语音合成。两个后端：
//   edge —— 微软 Edge 朗读接口，联网、秒出、音色是通用女声
//   gsv  —— 本机 GPT-SoVITS 服务，声线是可露希尔本人，需要显存、慢一点
// 结果按「文本 + 音色/参考 + 语速」做磁盘缓存，重复的话不重复请求

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const GSV = require('./gsv');

const CACHE_DIR = path.join(os.tmpdir(), 'closure-tts');
try { fs.mkdirSync(CACHE_DIR, { recursive: true }); } catch (_) {}

// 默认音色，面板里可换
const VOICES = [
  { id: 'zh-CN-XiaoyiNeural', name: '晓伊 · 少女音（推荐）' },
  { id: 'zh-CN-XiaoxiaoNeural', name: '晓晓 · 温柔' },
  { id: 'zh-CN-liaoning-XiaobeiNeural', name: '小北 · 东北味' },
  { id: 'zh-CN-shaanxi-XiaoniNeural', name: '小妮 · 陕西味' },
  { id: 'zh-CN-XiaochenNeural', name: '晓辰 · 轻松闲聊' },
];

const ENGINES = [
  { id: 'gsv', name: '可露希尔本人（本地模型，需显卡）' },
  { id: 'edge', name: '通用女声（云端，秒出）' },
];

let libPromise = null;
function loadLib() {
  if (!libPromise) libPromise = import('msedge-tts');
  return libPromise;
}

function cacheKey(text, voice, rate, pitch) {
  return crypto.createHash('md5').update([text, voice, rate, pitch].join('|')).digest('hex');
}

// 缓存上限：超过 400 个文件就清掉一半最旧的
function trimCache() {
  try {
    const files = fs.readdirSync(CACHE_DIR)
      .filter((f) => f.endsWith('.mp3'))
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

async function edgeSynth(clean, opt) {
  const voice = (opt && opt.voice) || VOICES[0].id;
  const rate = Number((opt && opt.rate) || 1.05);
  const pitch = Number((opt && opt.pitch) || 0);

  const file = path.join(CACHE_DIR, cacheKey(clean, voice, rate, pitch) + '.mp3');
  try {
    if (fs.existsSync(file)) {
      const st = fs.statSync(file);
      if (st.size > 1024) return fs.readFileSync(file);
    }
  } catch (_) {}

  const { MsEdgeTTS, OUTPUT_FORMAT } = await loadLib();
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

  let req = tts.toStream(clean, { rate, pitch: (pitch >= 0 ? '+' : '') + pitch + 'Hz' });
  if (req && typeof req.then === 'function') req = await req;

  const chunks = [];
  await new Promise((resolve, reject) => {
    let done = false;
    const finish = () => { if (done) return; done = true; resolve(); };
    req.audioStream.on('data', (d) => chunks.push(Buffer.from(d)));
    req.audioStream.on('end', finish);
    req.audioStream.on('close', finish);
    req.audioStream.on('error', (e) => { if (done) return; done = true; reject(e); });
  });

  const buf = Buffer.concat(chunks);
  if (buf.length < 1024) throw new Error('合成结果为空');
  try { fs.writeFileSync(file, buf); } catch (_) {}
  trimCache();
  return buf;
}

function gsvOpt(opt) {
  const o = opt || {};
  return Object.assign(GSV.defaults(), o.gsv || {}, {
    speed: Number(o.speed || o.rate || 1.0),
  });
}

/**
 * 合成为可露希尔的声音，服务没起来时不等，直接交给上层兜底
 * @returns {Promise<{buf:Buffer, mime:string, engine:string}|null>}
 */
async function synthVoice(clean, opt) {
  const g = gsvOpt(opt);
  const h = await GSV.health(g);
  if (h.ready) {
    const buf = await GSV.synth(clean, g);
    if (buf) return { buf, mime: 'audio/wav', engine: 'gsv' };
  } else {
    GSV.ensure(g); // 这次用不上，下一句就能用
  }
  return null;
}

/**
 * 合成一句
 * @returns {Promise<{buf:Buffer, mime:string, engine:string}|null>}
 */
async function synth(text, opt) {
  const o = opt || {};
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  if (o.engine === 'gsv') {
    try {
      const r = await synthVoice(clean, o);
      if (r) return r;
    } catch (_) { /* 降级到 Edge */ }
  }

  const buf = await edgeSynth(clean, o);
  return { buf, mime: 'audio/mp3', engine: 'edge' };
}

// 试听用：等得久一点，愿意等模型加载
async function synthWait(text, opt) {
  const o = opt || {};
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  if (o.engine !== 'gsv') return synth(clean, o);

  const g = gsvOpt(o);
  let h = await GSV.health(g);
  if (!h.ok) {
    GSV.ensure(g);
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      h = await GSV.health(g);
      if (h.ready) break;
    }
  } else if (!h.ready) {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      h = await GSV.health(g);
      if (h.ready) break;
    }
  }
  if (!h.ready) {
    const e = new Error(h.msg || '语音服务没起来');
    e.engineDown = true;
    throw e;
  }
  const buf = await GSV.synth(clean, g);
  return { buf, mime: 'audio/wav', engine: 'gsv' };
}

function toDataUrl(buf, mime) {
  return 'data:' + (mime || 'audio/mpeg') + ';base64,' + buf.toString('base64');
}

module.exports = { synth, synthWait, toDataUrl, VOICES, ENGINES, CACHE_DIR, GSV };