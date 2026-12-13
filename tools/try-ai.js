// 不启动 UI，直接用桌宠自己的 ai/ 模块跑几句，看看接上 DeepSeek 后的实际口气
// 用法：$env:CP_KEY='sk-xxx'; node tools\try-ai.js
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const cfgPath = path.join(process.env.APPDATA, 'ClosurePetWeb', 'config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

const key = (process.env.CP_KEY || '').trim();
if (!key) { console.error('缺 CP_KEY'); process.exit(1); }
cfg.ai.profiles.forEach((p) => { p.apiKey = key; });

const ai = require(path.join(root, 'ai', 'index.js'));

const vars = { time: new Date().toLocaleString('zh-CN'), weather: '泉州 多云 17℃', state: '待机' };
const asks = [
  '博士：在吗？今天有点忙',
  '博士：我自行车刹车有异响，怎么办',
  '博士：你是不是 AI 啊',
];

(async () => {
  for (const q of asks) {
    process.stdout.write(`\n【博士】${q.replace(/^博士：/, '')}\n【可露希尔】`);
    let buf = '';
    const r = await ai.send({
      cfg,
      memory: null,
      userText: q.replace(/^博士：/, ''),
      vars,
      onDelta: (d) => { buf += d; process.stdout.write(d); },
    });
    console.log(`\n   · ${r.profile} | in ${r.promptTokens} / out ${r.completionTokens} tok | 约 ¥${r.costCny.toFixed(4)}`);
  }
})().catch((e) => console.error('出错：' + e.message));