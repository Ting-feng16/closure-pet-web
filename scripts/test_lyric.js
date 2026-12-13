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
  const urls = [
    `https://music.163.com/api/search/get?s=${kw}&type=1&limit=3&offset=0`,
    `https://music.163.com/api/cloudsearch/pc?s=${kw}&type=1&limit=3&offset=0`,
  ];
  for (const u of urls) {
    try {
      const r = await get(u);
      console.log('[SEARCH]', u.slice(0, 62), '->', r.status, r.body.slice(0, 220).replace(/\s+/g, ' '));
    } catch (e) {
      console.log('[SEARCH-ERR]', u.slice(0, 62), e.message);
    }
  }
})();