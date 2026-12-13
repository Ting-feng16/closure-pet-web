// 把 API Key 写进桌宠的加密存储（secret.bin），等价于在控制面板里手动粘贴
// 用法（PowerShell）：
//   $env:CP_ID='deepseek'; $env:CP_KEY='sk-xxxx'; & .\node_modules\electron\dist\electron.exe .\tools\set-key.js
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

app.whenReady().then(() => {
  const id = (process.env.CP_ID || 'deepseek').trim();
  const key = (process.env.CP_KEY || '').trim();
  if (!key) { console.log('缺 CP_KEY，没写'); app.quit(); return; }

  const dir = path.join(process.env.APPDATA || '.', 'ClosurePetWeb');
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, 'secret.bin');

  let obj = {};
  try {
    if (fs.existsSync(p)) {
      const b = fs.readFileSync(p);
      const txt = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf8');
      obj = JSON.parse(txt) || {};
    }
  } catch (_) { obj = {}; }

  obj[id] = key;
  const txt = JSON.stringify(obj);
  const buf = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(txt) : Buffer.from(txt, 'utf8');
  fs.writeFileSync(p, buf);

  console.log(`已写入 ${id}，长度 ${key.length}，加密=${safeStorage.isEncryptionAvailable()}，文件=${p}`);
  app.quit();
});