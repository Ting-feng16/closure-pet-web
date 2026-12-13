const https = require('https');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';

function httpGet(url, headers = {}, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': UA,
        'Referer': 'https://music.163.com/',
        'Cookie': 'os=pc; appver=8.9.70',
        ...headers,
      },
      timeout,
    }, (res) => {
      let d = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (d += c));
      res.on('end', () => resolve(d));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
  });
}

function norm(s) {
  return String(s || '')
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】/g, '')
    .replace(/[\s\-_·・.,'":;!?\/\\|+&~`@#$%^*=<>{}\[\]]/g, '')
    .trim();
}

/** LRC 文本 -> [{ t: 秒, s: 文本 }]，已排序、去重、滤掉开头制作信息 */
function parseLrc(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const out = [];
  const tagRe = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const skipRe = /^(作词|作曲|编曲|制作人|合声编写|合声|和声|吉他|贝斯|贝斯手|鼓手|鼓|键盘|钢琴|弦乐|小提琴|大提琴|二胡|琵琶|古筝|长笛|萨克斯|配唱|混音|母带|录音|监制|出品|发行|统筹|艺人统筹|企划|策划|营销|推广|文案|封面|词|曲|op|sp|原唱|翻唱|后期|a&r)\s*[:：]/i;
  for (const line of raw.split(/\r?\n/)) {
    const tags = [];
    let m;
    tagRe.lastIndex = 0;
    while ((m = tagRe.exec(line))) {
      const mm = parseInt(m[1], 10);
      const ss = parseInt(m[2], 10);
      let frac = m[3] ? parseInt(m[3], 10) : 0;
      if (m[3] && m[3].length === 2) frac *= 10;
      tags.push(mm * 60 + ss + frac / 1000);
    }
    if (!tags.length) continue;
    const text = line.replace(tagRe, '').trim();
    if (!text) continue;
    const t = Math.min(...tags);
    if (t < 25 && skipRe.test(text)) continue;
    if (/^(录音|混音|母带|制作|编曲|和声|合声)[^：:]{0,8}[：:]/.test(text)) continue;
    if (t < 3 && / - /.test(text)) continue;
    for (const ts of tags) out.push({ t: ts, s: text });
  }
  out.sort((a, b) => a.t - b.t);
  const dedup = [];
  for (const x of out) {
    const last = dedup[dedup.length - 1];
    if (last && last.s === x.s && Math.abs(last.t - x.t) < 0.35) continue;
    dedup.push(x);
  }
  return dedup;
}

/** 搜索候选并按标题/歌手/时长打分，返回 { id, name, artist } */
async function searchSong(title, artist, durationMs) {
  const kw = [title, artist].filter(Boolean).join(' ');
  if (!kw) return null;
  const url = 'https://music.163.com/api/search/get?s=' + encodeURIComponent(kw) + '&type=1&limit=20&offset=0';
  let data;
  try {
    const raw = await httpGet(url);
    data = JSON.parse(raw);
  } catch (_) {
    return null;
  }
  const songs = (data && data.result && data.result.songs) || [];
  if (!songs.length) return null;

  const nt = norm(title);
  const na = norm(artist);
  let best = null;
  let bestScore = -1;
  for (const s of songs) {
    let sc = 0;
    const ns = norm(s.name);
    if (ns === nt) sc += 60;
    else if (ns && nt && (ns.includes(nt) || nt.includes(ns))) sc += 32;
    const names = (s.artists || s.ar || []).map((a) => norm(a.name));
    if (na && names.some((n) => n && n === na)) sc += 60;
    else if (na && names.some((n) => n && (n.includes(na) || na.includes(n)))) sc += 34;
    if (durationMs && s.duration) {
      const d = Math.abs(s.duration - durationMs);
      if (d < 2500) sc += 40;
      else if (d < 7000) sc += 18;
      else if (d > 25000) sc -= 20;
    }
    if (sc > bestScore) { bestScore = sc; best = s; }
  }
  if (!best || bestScore < 30) return null;
  return {
    id: best.id,
    name: best.name,
    artist: ((best.artists || best.ar || []).map((a) => a.name).join(', ')),
    duration: best.duration,
    score: bestScore,
  };
}

async function fetchLyricById(id) {
  const url = 'https://music.163.com/api/song/lyric?os=pc&id=' + id + '&lv=1&kv=1&tv=-1';
  try {
    const raw = await httpGet(url);
    const j = JSON.parse(raw);
    return (j && j.lrc && j.lrc.lyric) || '';
  } catch (_) {
    return '';
  }
}

const cache = new Map();

/** 主入口：按标题/歌手/时长取歌词，返回 { song, lines, translated } */
async function resolve(title, artist, durationMs) {
  const key = norm(title) + '|' + norm(artist);
  if (cache.has(key)) return cache.get(key);
  const song = await searchSong(title, artist, durationMs);
  if (!song) {
    const miss = { song: null, lines: [] };
    cache.set(key, miss);
    return miss;
  }
  const raw = await fetchLyricById(song.id);
  const lines = parseLrc(raw);
  const hit = { song, lines };
  cache.set(key, hit);
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  return hit;
}

/** 时间轴：兼容“系统上报进度”和“本地计时”两种来源 */
class Timeline {
  constructor() {
    this.reset();
  }
  reset() {
    this.key = '';
    this.startAt = 0;
    this.pausedAt = 0;
    this.offset = 0;
    this.playing = false;
    this.dur = 0;
  }
  /** 切换歌曲 */
  start(key, durationSec) {
    this.reset();
    this.key = key;
    this.dur = durationSec || 0;
    this.startAt = Date.now();
    this.playing = true;
  }
  setPlaying(on) {
    const now = Date.now();
    if (on === this.playing) return;
    if (on) {
      if (this.pausedAt) this.startAt += now - this.pausedAt;
      this.pausedAt = 0;
      this.playing = true;
    } else {
      this.pausedAt = now;
      this.playing = false;
    }
  }
  /** 用系统上报的进度校准（pos 秒） */
  calibrate(posSec) {
    if (typeof posSec !== 'number' || posSec < 0.5) return;
    const local = (Date.now() - this.startAt) / 1000 + this.offset;
    if (Math.abs(posSec - local) > 2.5) {
      this.startAt = Date.now();
      this.offset = posSec;
    }
  }
  now() {
    if (!this.startAt) return 0;
    if (!this.playing && this.pausedAt) {
      return (this.pausedAt - this.startAt) / 1000 + this.offset;
    }
    return (Date.now() - this.startAt) / 1000 + this.offset;
  }
  ratio() {
    if (!this.dur) return 0;
    return Math.max(0, Math.min(1, this.now() / this.dur));
  }
}

module.exports = { resolve, parseLrc, norm, Timeline, searchSong, fetchLyricById };