const L = require('../lib/lyric.js');

(async () => {
  for (const [t, a, d] of [
    ['晴天', '周杰伦', 269000],
    ['起风了', '买辣椒也用券', 325000],
    ['Lemon', '米津玄師', 255000],
  ]) {
    const r = await L.resolve(t, a, d);
    console.log('===', t, '/', a);
    console.log('song:', r.song && r.song.name, '|', r.song && r.song.artist, '| score', r.song && r.song.score, '| dur', r.song && r.song.duration);
    console.log('lines:', r.lines.length);
    console.log(r.lines.slice(0, 4).map((x) => `[${x.t.toFixed(1)}] ${x.s}`).join('\n'));
    console.log('');
  }
})();