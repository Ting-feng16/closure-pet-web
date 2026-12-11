// 从 docs/index.html 抽出所有可见文字，生成可编辑清单 + 占位模板
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const srcPath = path.join(root, 'docs', 'index.html');
const src = fs.readFileSync(srcPath, 'utf8');

// 1) script / style 换成占位，避免代码被当正文
const blocks = [];
let html = src.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, (m) => {
  blocks.push(m);
  return `\u0001B${blocks.length - 1}\u0001`;
});

// 2) 按 <section> 划分区块，名字取区块内第一个 h2 / h3
const secs = [];
const sre = /<section([^>]*)>/g;
let sm;
while ((sm = sre.exec(html))) {
  const cls = (sm[1].match(/class="([^"]*)"/) || [, ''])[1].trim();
  let name = '';
  const win = html.slice(sm.index, sm.index + 500);
  const t = win.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/);
  if (t) name = t[1].replace(/<[^>]*>/g, '').replace(/^0?\d+/, '').replace(/\s+/g, ' ').trim();
  if (!name) name = cls === 'hero' ? '顶部横幅' : (cls === 'share' ? '分享给粥友' : '正文');
  secs.push({ off: sm.index, name });
}

// 3) 提取正文文字节点
const nodes = [];
html = html.replace(/>([^<>]+)</g, (m, t, offset) => {
  const core = t.replace(/\s+/g, ' ').trim();
  if (!core) return m;
  if (/^(\u0001B\d+\u0001\s*)+$/.test(core)) return m;   // script/style 占位
  const lead = t.match(/^\s*/)[0];
  const trail = t.match(/\s*$/)[0];
  const id = nodes.length + 1;
  let sec = '顶部横幅';
  for (const s of secs) if (s.off < offset) sec = s.name;
  nodes.push({ id, text: core, sec });
  return `>${lead}@@T${id}@@${trail}<`;
});

// 4) 还原 script / style
html = html.replace(/\u0001B(\d+)\u0001/g, (m, i) => blocks[Number(i)]);

fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.writeFileSync(path.join(root, 'build', 'copy-template.html'), html, 'utf8');

const unescape = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

const lines = [];
lines.push('# 可露希尔桌宠 · 发布页文案清单');
lines.push('# 改法：只改每行 [编号] 后面的内容；编号、行数、区块标题行都别动。');
lines.push('# 空白行和 # 开头的行会被忽略。改完把文件发回来，我按编号覆盖回页面。');
lines.push('');

let cur = null;
for (const n of nodes) {
  if (n.sec !== cur) {
    cur = n.sec;
    if (lines[lines.length - 1] !== '') lines.push('');
    lines.push(`# ────────── ${cur} ──────────`);
  }
  lines.push(`[${String(n.id).padStart(3, '0')}] ${unescape(n.text)}`);
}

fs.writeFileSync(path.join(root, '发布页文案.txt'), '\uFEFF' + lines.join('\r\n'), 'utf8');
console.log('文本节点 ' + nodes.length + ' 条，区块 ' + secs.length + ' 个：' + secs.map(s => s.name).join(' / '));