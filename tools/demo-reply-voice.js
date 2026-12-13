// 走一遍真实链路：DeepSeek 回复 → 清洗 → 合成语音，产出一个可试听文件
// 用法：$env:CP_KEY='sk-xxx'; node tools\demo-reply-voice.js "博士说的话"
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'ClosurePetWeb', 'config.json'), 'utf8'));
const key = (process.env.CP_KEY || '').trim();
if (!key) { console.error('缺 CP_KEY'); process.exit(1); }
cfg.ai.profiles.forEach((p) => { p.apiKey = key; });

const AI = require(path.join(root, 'ai', 'index.js'));
const TTS = require(path.join(root, 'lib', 'tts.js'));

const vars = { time: new Date().toLocaleString('zh-CN'), weather: '泉州 多云 17℃', state: '待机' };
const ask = process.argv[2] || '博士：这台电脑最近有点卡，你能帮我看看吗';

function cleanForSpeech(s) {
  let t = String(s || '');
  t = t.replace(/（[^）]{0,40}）/g, '').replace(/\([^)]{0,40}\)/g, '');
  t = t.replace(/[*_`#>~|]/g, '');
  t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');
  t = t.replace(/\s+/g, ' ').trim();
  return t;
}

(async () => {
  const r = await AI.send({ cfg, memory: null, userText: ask.replace(/^博士：/, ''), vars, onDelta: () => {} });
  console.log('【回复】' + r.text);

  let say = cleanForSpeech(r.text);
  if (say.length > 90) {
    say = say.slice(0, 90);
    const p = Math.max(say.lastIndexOf('。'), say.lastIndexOf('！'), say.lastIndexOf('？'), say.lastIndexOf('，'));
    if (p > 54) say = say.slice(0, p + 1);
    say += '……';
  }
  console.log('【朗读】' + say);

  const buf = await TTS.synth(say, { voice: 'zh-CN-XiaoyiNeural', rate: 1.05, pitch: 0 });
  const out = path.join(root, 'build', 'tts-demo', 'reply.mp3');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  console.log('已保存 ' + out + ' | ' + buf.length + ' bytes');
})().catch((e) => console.error('失败：' + e.message));