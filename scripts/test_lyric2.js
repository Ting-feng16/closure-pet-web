const https = require('https');

function get(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36',
        'Referer': 'https://music.163.com/',
        ...headers,
      },
      timeout: 10000,
    }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}

(async () => {
  const kw = encodeURIComponent('晴天 周杰伦');
  const r = await get(`https://music.163.com/api/search/get?s=${kw}&type=1&limit=1&offset=0`);
  const j = JSON.parse(r.body);
  const song = j.result && j.result.songs && j.result.songs[0];
  console.log('[SONG]', song && song.id, song && song.name, '/', song && song.artists && song.artists.map(a => a.name).join(','));
  if (!song) return;

  for (const u of [
    `https://music.163.com/api/song/lyric?os=pc&id=${song.id}&lv=1&kv=1&tv=-1`,
    `https://music.163.com/api/song/lyric?id=${song.id}&lv=1&kv=1&tv=-1`,
  ]) {
    try {
      const lr = await get(u, { Cookie: 'os=pc; appver=8.9.70' });
      let body;
      try { body = JSON.parse(lr.body); } catch (_) { body = null; }
      const lrc = body && body.lrc && body.lrc.lyric;
      console.log('[LYRIC]', lr.status, 'len=' + (lrc ? lrc.length : 0), 'code=' + (body && body.code));
      if (lrc) console.log(lrc.split('\n').slice(0, 8).join(' | '));
    } catch (e) {
      console.log('[LYRIC-ERR]', e.message);
    }
  }
})();