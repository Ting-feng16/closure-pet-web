const { app, BrowserWindow, ipcMain, screen, Tray, Menu, globalShortcut, nativeImage, session, desktopCapturer, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile, spawn, spawnSync } = require('child_process');
const UPD = require('./lib/updater');

// 打包版可能跑在没有 pwsh 7 的机器上，退回到系统自带的 5.1
// 注意：有些机器 PATH 里没有 System32（被优化工具删掉），所以一律走绝对路径
const PS_EXE = (() => {
  const sys = process.env.SystemRoot || 'C:\\Windows';
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const cands = [
    path.join(pf, 'PowerShell', '7', 'pwsh.exe'),
    path.join(sys, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  ];
  for (const c of cands) {
    try { if (fs.existsSync(c)) return c; } catch (_) {}
  }
  return null;
})();
const hasPwsh = !!PS_EXE && /pwsh/i.test(PS_EXE);

// 开机音效不需要用户点击即可自动播放
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// ───────── 单实例锁 ─────────
// 第二次启动直接把已有实例叫到前面来，不再开一份新的占内存
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}
app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return;
  try {
    win.show();
    win.setAlwaysOnTop(true);
    setTimeout(() => {
      try { win.setAlwaysOnTop(cfg.top !== false); } catch (_) {}
    }, 1500);
    showBubble('已经在这儿了，博士。', 2400);
  } catch (_) {}
});

// ───────── 配置 ─────────
const APP_DATA = path.join(process.env.APPDATA || __dirname, 'ClosurePetWeb');
fs.mkdirSync(APP_DATA, { recursive: true });
const CFG_PATH = path.join(APP_DATA, 'config.json');

// 兜底：主进程任何漏网的异常都写日志，别弹 "A JavaScript error occurred" 把程序顶掉
process.on('uncaughtException', (err) => {
  try {
    fs.appendFileSync(path.join(APP_DATA, 'crash.log'),
      `[${new Date().toISOString()}] ${(err && err.stack) || err}\n`);
  } catch (_) {}
});

const DEFAULTS = {
  cfgVer: 1,
  scale: 0.30,
  pos: null,
  mirror: false,
  bubble: true,
  bubbleScale: 60,
  volume: 70,
  lang: 'zh',
  plate: true,
  top: true,
  follow: true,
  idleActs: true,
  dance: true,
  alarms: [],
  city: '泉州',
  weather: true,
  weatherSpeak: true,
  weatherDate: '',
  fps: 120,
  bubblePos: 'above',
  swaySpeed: 0,
  through: false,
  form: 'base',
  roam: true,
  roamSpeed: 0,
  animRate: 1,
  walkTurn: true,
  dblClickAction: 'panel',
  updateChannel: 'stable',
  bootAnim: true,
  bootSound: true,
  ai: {
    enabled: true,
    profiles: [{
      id: 'deepseek',
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      temperature: 0.8,
      maxTokens: 512,
    }],
    activeProfile: 'deepseek',
    window: { bubbleMirror: true, bubbleMaxChars: 60 },
    persona: { custom: '', memory: true },
    hotkey: 'Control+Alt+C',
  },
  tts: {
    enabled: true,
    engine: 'gsv',
    voice: 'zh-CN-XiaoyiNeural',
    rate: 1.05,
    pitch: 0,
    maxChars: 90,
    chatOnly: true,
    gsv: {
      root: 'E:\\AI\\gsv\\GPT-SoVITS',
      python: 'E:\\AI\\gsv\\venv\\Scripts\\python.exe',
      port: 9880,
      ref: 'E:/AI/gsv/refs/ref_coffee.wav',
      refText: '给，咖啡。看你那黑眼圈，昨晚又熬夜了吧？',
      autoStart: true,
    },
  },
};

let cfg = { ...DEFAULTS };
let lastState = { fps: 0, form: 'base', music: false };
try {
  Object.assign(cfg, JSON.parse(fs.readFileSync(CFG_PATH, 'utf8')));
} catch (_) {}
cfg.tts = Object.assign({}, DEFAULTS.tts, cfg.tts || {});

function saveCfg() {
  try { fs.writeFileSync(CFG_PATH, JSON.stringify(cfg, null, 2)); return true; } catch (e) { return false; }
}

// ───────── AI：密钥加密存储 + 对话记忆 ─────────
const AI = require('./ai');
const AIMemory = require('./ai/memory');
const AITemplates = require('./ai/templates');
const TTS = require('./lib/tts');

const SECRET_PATH = path.join(APP_DATA, 'secret.bin');
const AI_MEM_PATH = path.join(APP_DATA, 'ai-memory.json');

function loadSecrets() {
  try {
    const buf = fs.readFileSync(SECRET_PATH);
    if (!buf || !buf.length) return {};
    const txt = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8');
    return JSON.parse(txt) || {};
  } catch (_) { return {}; }
}

function saveSecrets(obj) {
  try {
    const txt = JSON.stringify(obj || {});
    const buf = safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(txt)
      : Buffer.from(txt, 'utf8');
    fs.writeFileSync(SECRET_PATH, buf);
    return true;
  } catch (_) { return false; }
}

// 给配置里的每个 profile 注入对应的 Key（Key 不进 config.json）
function effectiveAiCfg() {
  const secrets = loadSecrets();
  const c = JSON.parse(JSON.stringify(cfg.ai || {}));
  for (const p of (c.profiles || [])) p.apiKey = secrets[p.id] || '';
  return c;
}

const aiMemory = new AIMemory(AI_MEM_PATH);
let aiAbort = null;

// ───────── 几何（与原版 main.py 对齐）─────────
const BASE_DIM = { skin: [888, 748], base: [430, 505] };
const FOOT_BOTTOM = { base_walk: 0.7782, base_idle: 0.7782, base_sit: 0.9901, base_sleep: 0.8337 };

function bodySize(form, scale) {
  const d = BASE_DIM[form] || BASE_DIM.skin;
  return {
    w: Math.max(90, Math.round(d[0] * scale)),
    h: Math.max(80, Math.round(d[1] * scale)),
  };
}

function padOf(form, body) {
  return form === 'base'
    ? Math.max(6, Math.round(body.h * 0.05))
    : Math.max(10, Math.round(body.h * 0.085));
}

function footGap(form, body, clip) {
  const pad = padOf(form, body);
  if (form !== 'base') return pad;
  const ratio = FOOT_BOTTOM[clip] ?? 0.7782;
  return pad + Math.round(body.h * (1.0 - ratio));
}

function winSize(form, scale) {
  const body = bodySize(form, scale);
  const pad = padOf(form, body);
  return { w: body.w + 2 * pad, h: body.h + 2 * pad, pad, body };
}

// ───────── 窗口状态 ─────────
let win = null;
let tray = null;
let passThrough = false;
let sizeCache = null;

function defaultPos(size) {
  const d = screen.getPrimaryDisplay();
  const wa = d.workArea;
  const body = size.body;
  const gap = footGap(cfg.form, body, cfg.form === 'base' ? 'base_idle' : 'idle');
  return {
    x: wa.x + wa.width - size.w - 30,
    y: wa.y + wa.height - size.h + gap - 4,
  };
}

// ───────── PRTS 开机动画 ─────────
let bootWin = null;

function showBoot() {
  if (!cfg.bootAnim) return;
  try {
    const b = screen.getPrimaryDisplay().bounds;
    bootWin = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      focusable: false,
      show: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    bootWin.setAlwaysOnTop(true, 'screen-saver');
    bootWin.loadFile(path.join(__dirname, 'boot.html'), {
      search: cfg.bootSound ? 'sound=1' : 'sound=0',
    });
    // boot.html 自己在 5.2s 开始淡出，语音到 5.7s，留足余量后关窗
    setTimeout(() => {
      try { if (bootWin && !bootWin.isDestroyed()) bootWin.close(); } catch (_) {}
      bootWin = null;
    }, 6500);
  } catch (e) {
    console.warn('boot animation failed:', e && e.message);
  }
}

function createWindow() {
  sizeCache = winSize(cfg.form, cfg.scale);
  const pos = cfg.pos ? { x: cfg.pos[0], y: cfg.pos[1] } : defaultPos(sizeCache);

  win = new BrowserWindow({
    width: sizeCache.w,
    height: sizeCache.h,
    x: pos.x,
    y: pos.y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: !!cfg.top,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    roundedCorners: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // 注意：screen-saver 层级会让窗口不接收鼠标事件，只能用 normal
  if (cfg.top) win.setAlwaysOnTop(true, 'normal');
  if (cfg.through) {
    passThrough = true;
    win.setIgnoreMouseEvents(true, { forward: true });
  }
  win.webContents.on('console-message', (_e, _lv, msg) => console.log('[R]', msg));
  win.loadFile('index.html', process.env.HUD ? { query: { hud: '1' } } : undefined);

  win.on('moved', () => {
    if (!win) return;
    cfg.pos = win.getPosition();
  });
  win.on('resize', () => {
    console.log('RESIZE', JSON.stringify(win.getBounds()));
  });

  // 最小化 / 隐藏时让渲染层彻底停下，别在看不见的时候继续解码
  const sendPause = (v) => {
    try { if (win && !win.isDestroyed()) win.webContents.send('pet:pause', v); } catch (_) {}
  };
  win.on('minimize', () => sendPause(true));
  win.on('restore', () => sendPause(false));
  win.on('hide', () => sendPause(true));
  win.on('show', () => sendPause(false));
}

app.whenReady().then(() => {
  // 系统声音回环：渲染层 getDisplayMedia 时自动回，不弹选择框
  try {
    session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen'] });
        if (!sources.length) return callback({});
        callback({ video: sources[0], audio: 'loopback' });
      } catch (_) { callback({}); }
    });
  } catch (_) {}

  showBoot();
  createWindow();
  setupIpc();
  setupTray();
  setupHotkey();
  scheduleWeather();
  setTimeout(startPlate, 2500);
  setInterval(checkAlarms, 20000);

  // 本地语音模型加载要半分钟，开机就让它先热起来，别等第一句话
  if (cfg.tts && cfg.tts.engine === 'gsv') {
    setTimeout(() => { try { TTS.GSV.ensure(cfg.tts.gsv || {}); } catch (_) {} }, 4000);
  }
  // 启动 8 秒后查一次更新（之后每 6 小时一次）
  setTimeout(checkUpdate, 8000);
  setInterval(checkUpdate, 6 * 3600 * 1000);
  if (process.env.AUTOMUSIC) {
    setInterval(async () => {
      try {
        const s = await win.webContents.executeJavaScript(
          'JSON.stringify({lvl:Math.round(window.__musicLevel()*1000)/1000, e:Math.round(energy*1000)/1000, a:Math.round(swayA*100)/100})'
        );
        console.log('LVL', s);
      } catch (_) {}
    }, 1200);
  }
  if (process.env.AUTODUMP) {
    setInterval(async () => {
      try {
        const s = await win.webContents.executeJavaScript(
          'JSON.stringify({y:Math.round(posY),g:Math.round(groundLine()),act:anchorInfo.active,busy:player.busy,st:roam.state,pause:Math.round(roam.pause-performance.now())})'
        );
        console.log('DUMP', s);
      } catch (e) { console.log('DUMP_ERR', e.message); }
    }, 3000);
  }
  if (process.env.AUTOPERCH2) {
    setTimeout(async () => {
      try {
        const s = winSize(cfg.form, cfg.scale);
        const body = bodySize(cfg.form, cfg.scale);
        const gap = footGap(cfg.form, body, 'base_idle');
        const x = 460;
        const y = 300 - s.h + gap;
        win.setBounds({ x, y, width: s.w, height: s.h });
        await new Promise((r) => setTimeout(r, 600));
        await tryPerch();
        const a = win.getBounds();
        console.log('PERCH2', JSON.stringify({
          put: [x, y], after: a, mode: anchor ? anchor.mode : null,
          expectY: 300 + gap - s.h + 5, gap, h: s.h,
        }));
        for (let i = 1; i <= 8; i++) {
          setTimeout(() => {
            console.log('FOLLOW' + i, JSON.stringify({
              b: win.getBounds(),
              top: anchor ? anchor.rect[1] : null,
              mode: anchor ? anchor.mode : null,
            }));
          }, i * 2500);
        }
      } catch (e) { console.log('PERCH2_ERR', e.message); }
    }, 5000);
  }
  if (process.env.AUTOPERCH) {
    setTimeout(() => {
      openPanel();
      setTimeout(async () => {
        try {
          const pb = panelWin.getBounds();
          const s = winSize(cfg.form, cfg.scale);
          const body = bodySize(cfg.form, cfg.scale);
          const gap = footGap(cfg.form, body, 'base_idle');
          const x = pb.x + 40;
          const y = pb.y - s.h + gap;
          win.setBounds({ x, y, width: s.w, height: s.h });
          await new Promise((r) => setTimeout(r, 500));
          await tryPerch();
          console.log('PERCH', JSON.stringify({
            panel: pb, put: [x, y], after: win.getBounds(),
            mode: anchor ? anchor.mode : null, want: pb.y + gap - s.h + 5,
          }));
        } catch (e) { console.log('PERCH_ERR', e.message); }
      }, 1600);
    }, 3500);
  }
  if (process.env.AUTOPANEL) {
    setTimeout(() => { openPanel(); }, 4000);
  }
  if (process.env.AUTOFULL) {
    setTimeout(async () => {
      try {
        const { desktopCapturer } = require('electron');
        const d = screen.getPrimaryDisplay();
        const srcs = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) },
        });
        fs.writeFileSync(path.join(__dirname, 'full.png'), srcs[0].thumbnail.toPNG());
        console.log('FULL_OK', JSON.stringify({ b: win.getBounds(), bub: bwin ? bwin.getBounds() : null }));
      } catch (e) { console.log('FULL_ERR', e.message); }
    }, Number(process.env.AUTOFULL) || 8000);
  }
  if (process.env.AUTOBUBBLE) {
    setTimeout(async () => {
      console.log('DIAG', JSON.stringify({
        vis: win.isVisible(),
        top: win.isAlwaysOnTop(),
        b: win.getBounds(),
        bub: bwin ? { vis: bwin.isVisible(), b: bwin.getBounds() } : null,
      }));
      const ok = await win.webContents.executeJavaScript('trigger("talk","interact")').catch((e) => 'ERR ' + e.message);
      console.log('TRIGGER', ok);
      const dtest = await win.webContents.executeJavaScript('window.pet.loadJson("assets/dialogues.json").then(r=>r?Object.keys(r).length:-1)');
      console.log('DTEST', dtest);
      console.log('WINB', JSON.stringify({ b: win.getBounds(), c: win.getContentBounds() }));
      setTimeout(() => {
        console.log('DIAG2', JSON.stringify({
          bub: bwin ? { vis: bwin.isVisible(), b: bwin.getBounds(), top: bwin.isAlwaysOnTop() } : null,
        }));
      }, 1500);
    }, 6000);
  }
  if (process.env.AUTOCMP) {
    setTimeout(async () => {
      const d = screen.getPrimaryDisplay();
      const sz = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
      const meta = [];
      for (let i = 0; i < 40; i++) {
        try {
          const b = win.getBounds();
          const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: sz });
          fs.writeFileSync(path.join(__dirname, 'cmp', `s${String(i).padStart(3, '0')}.jpg`), srcs[0].thumbnail.toJPEG(70));
          meta.push({ i, b });
        } catch (_) {}
      }
      fs.writeFileSync(path.join(__dirname, 'cmp', 'meta.json'), JSON.stringify(meta));
      console.log('CMP_OK', meta.length);
      app.quit();
    }, 6000);
  }
  if (process.env.AUTOBURST3) {
    const dur = Number(process.env.AUTOBURST3) || 60000;
    const stopAt = Date.now() + dur;
    setTimeout(async () => {
      let i = 0;
      while (Date.now() < stopAt) {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, 'seq', `f${String(i).padStart(4, '0')}.jpg`), img.toJPEG(55));
        } catch (_) {}
        i++;
        await new Promise((r) => setTimeout(r, 150));
      }
      console.log('SEQ_OK', i);
      try {
        const s = await win.webContents.executeJavaScript(
          'JSON.stringify({bad: window.__badBitmap(), face: window.__faceAlerts()})'
        );
        console.log('WATCH', s);
      } catch (_) {}
      app.quit();
    }, 5000);
  }
  if (process.env.AUTOBURST) {
    setTimeout(async () => {
      for (let i = 0; i < 16; i++) {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, `burst-${String(i).padStart(2, '0')}.png`), img.toPNG());
        } catch (_) {}
        await new Promise((r) => setTimeout(r, 140));
      }
      console.log('BURST_OK');
      app.quit();
    }, 6000);
  }
  if (process.env.AUTOSNAP) {
    const grab = async () => {
      const st = await win.webContents.executeJavaScript(`(async()=>{
        const s=[];
        for (let i=0;i<3;i++){
          s.push({c: player.current, cache: player.cache.size, x: Math.round(window.screenX), y: Math.round(window.screenY)});
          await new Promise(r=>setTimeout(r,1000));
        }
        return {shots:s, fps: player.fps, rate: player.rate, total: player.total, clip: curClipName};
      })()`);
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(__dirname, 'snap-s0.png'), img.toPNG());
      console.log('SNAP_OK ' + JSON.stringify(st));
      app.quit();
    };
    setTimeout(grab, 6000);
  }
});

function setupHotkey() {
  // Ctrl+Alt+X 已被系统占用（实测 RegisterHotKey 返回 0），改用 F9
  const ok = globalShortcut.register('Control+Alt+F9', () => {
    passThrough = !passThrough;
    cfg.through = passThrough;
    if (win) {
      win.setIgnoreMouseEvents(passThrough, { forward: true });
      win.webContents.send('through', passThrough);
    }
    saveCfg();
  });
  try { fs.writeFileSync(path.join(__dirname, 'hotkey.txt'), String(ok)); } catch (_) {}

  // 呼出对话
  try { globalShortcut.register('Control+Alt+C', () => { openChat(); }); } catch (_) {}
}

function setupTray() {
  const iconPath = path.join(__dirname, 'assets', 'res', 'icon.png');
  let img = nativeImage.createFromPath(iconPath);
  if (img.isEmpty()) img = nativeImage.createEmpty();
  try { tray = new Tray(img.resize({ width: 16, height: 16 })); } catch (_) { return; }
  tray.setToolTip('可露希尔桌宠');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示 / 隐藏', click: () => { if (win) { win.isVisible() ? win.hide() : win.show(); } } },
    { label: '和可露希尔说话…', click: () => openChat() },
    { label: '控制面板…', click: () => openPanel() },
    { type: 'separator' },
    { label: '立绘形态', click: () => setForm('skin') },
    { label: '基建小人', click: () => setForm('base') },
    { type: 'separator' },
    { label: '鼠标穿透 (Ctrl+Alt+F9)', click: () => { if (win) win.webContents.send('toggle-through'); } },
    { label: '重置位置', click: () => {
      const s = winSize(cfg.form, cfg.scale);
      const p = defaultPos(s);
      if (win) {
        win.setBounds({ x: p.x, y: p.y, width: s.w, height: s.h });
        win.webContents.send('resized', { scale: cfg.scale, x: p.x, y: p.y });
      }
      cfg.pos = [p.x, p.y];
      saveCfg();
    } },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ]));
  tray.on('click', () => { if (win) { win.isVisible() ? win.hide() : win.show(); } });
}

function setForm(form) {
  cfg.form = form;
  cfg.pos = null;
  saveCfg();
  const s = winSize(form, cfg.scale);
  const p = defaultPos(s);
  sizeCache = s;
  if (win) {
    win.setBounds({ x: p.x, y: p.y, width: s.w, height: s.h });
    cfg.pos = [p.x, p.y];
    saveCfg();
    win.webContents.send('form', form);
  }
}

function setupIpc() {
  ipcMain.handle('cfg:get', () => ({ cfg, size: sizeCache }));

  ipcMain.handle('cfg:set', (_e, key, value) => {
    cfg[key] = value;
    saveCfg();
    if (win && !win.isDestroyed()) {
      if (key === 'top') win.setAlwaysOnTop(!!value, 'normal');
      if (key === 'through') {
        passThrough = !!value;
        win.setIgnoreMouseEvents(passThrough, { forward: true });
      }
      if (key === 'form') { setForm(value); return true; }
      if (key === 'scale') { applyResize(winSize(cfg.form, cfg.scale)); }
      if (key === 'plate') { if (value) startPlate(); else stopPlate(); }
      win.webContents.send('cfgchanged', cfg);
    }
    return true;
  });

  ipcMain.on('state:set', (_e, s) => { if (s && typeof s === 'object') lastState = s; });
  ipcMain.handle('state:get', () => lastState);

  ipcMain.handle('pet:mood', (_e, v) => {
    if (win && !win.isDestroyed()) win.webContents.send('cmd', { type: 'mood', v });
    return true;
  });

  ipcMain.handle('panel:open', () => { openPanel(); return true; });
  ipcMain.handle('panel:close', () => { if (panelWin && !panelWin.isDestroyed()) panelWin.hide(); return true; });

  // ── AI 对话 ──
  ipcMain.handle('chat:open', async () => { await openChat(); return true; });
  ipcMain.handle('chat:close', () => { if (chatWin && !chatWin.isDestroyed()) chatWin.close(); return true; });
  ipcMain.handle('chat:min', () => { if (chatWin && !chatWin.isDestroyed()) chatWin.minimize(); return true; });
  ipcMain.handle('ai:send', async (_e, text) => aiSend(text));
  ipcMain.handle('ai:cancel', () => { try { if (aiAbort) aiAbort.abort(); } catch (_) {} return true; });

  ipcMain.handle('ai:cfg', () => {
    const secrets = loadSecrets();
    const ai = JSON.parse(JSON.stringify(cfg.ai || {}));
    for (const p of (ai.profiles || [])) {
      p.hasKey = !!secrets[p.id];
      delete p.apiKey;
    }
    return {
      ai,
      templates: AITemplates,
      usage: aiMemory.data.usage,
      memoryTurns: aiMemory.data.turns.length,
      summary: aiMemory.data.summary,
    };
  });

  ipcMain.handle('ai:save', (_e, patch) => {
    if (patch && typeof patch === 'object') {
      cfg.ai = Object.assign({}, cfg.ai, patch);
      if (Array.isArray(cfg.ai.profiles)) {
        cfg.ai.profiles = cfg.ai.profiles.map((p) => {
          const q = { ...p };
          delete q.apiKey;
          delete q.hasKey;
          return q;
        });
      }
      saveCfg();
    }
    return { ok: true };
  });

  ipcMain.handle('ai:key:set', (_e, id, key) => {
    if (!id) return { ok: false };
    const secrets = loadSecrets();
    if (key) secrets[id] = String(key).trim();
    else delete secrets[id];
    return { ok: saveSecrets(secrets) };
  });

  ipcMain.handle('ai:test', async (_e, profile) => aiTest(profile));
  ipcMain.handle('ai:memory:clear', () => { aiMemory.clear(); return true; });
  ipcMain.handle('ai:usage', () => aiMemory.data.usage);

  // ── 语音 ──
  ipcMain.handle('tts:cfg', async () => ({
    tts: cfg.tts, voices: TTS.VOICES, engines: TTS.ENGINES,
    gsvState: await TTS.GSV.health((cfg.tts && cfg.tts.gsv) || {}),
  }));
  ipcMain.handle('tts:set', (_e, patch) => {
    cfg.tts = Object.assign({}, cfg.tts, patch || {});
    saveCfg();
    return { ok: true, tts: cfg.tts };
  });
  ipcMain.handle('tts:gsvState', async () => TTS.GSV.health((cfg.tts && cfg.tts.gsv) || {}));
  ipcMain.handle('tts:gsvStart', async () => {
    const g = (cfg.tts && cfg.tts.gsv) || {};
    const miss = [];
    if (!g.python || !fs.existsSync(g.python)) miss.push('python');
    if (!g.root || !fs.existsSync(path.join(g.root, 'gsv_server.py'))) miss.push('root');
    if (miss.length) {
      return { ok: false, reason: 'path', miss, state: { ok: false, ready: false, msg: 'path' } };
    }
    const h0 = await TTS.GSV.health(g);
    if (h0.ready) return { ok: true, state: h0 };
    const spawned = TTS.GSV.ensure(Object.assign({ autoStart: true }, g));
    // 首启要先 import torch 再加载两个模型，实测 50 秒上下，这里给足 150 秒
    for (let i = 0; i < 75; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const h = await TTS.GSV.health(g);
      if (h.ready) return { ok: true, state: h };
      if (!spawned && i >= 2) return { ok: false, reason: 'spawn', state: h };
    }
    return { ok: false, reason: 'timeout', state: await TTS.GSV.health(g) };
  });
  ipcMain.handle('tts:test', async (_e, patch) => {
    const t = Object.assign({}, cfg.tts, patch || {});
    try {
      const r = await TTS.synthWait('博士，这是可露希尔的声音，听着还习惯吗？', {
        engine: t.engine, voice: t.voice, rate: t.rate, pitch: t.pitch, gsv: t.gsv,
      });
      return { ok: true, url: TTS.toDataUrl(r.buf, r.mime), engine: r.engine };
    } catch (e) {
      return { ok: false, error: (e && e.message) || '合成失败', engineDown: !!(e && e.engineDown) };
    }
  });
  ipcMain.handle('weather:now', async () => {
    const t = await fetchWeather(true);
    if (t && win && !win.isDestroyed()) win.webContents.send('weather', t);
    return t;
  });

  ipcMain.handle('update:open', async () => {
    const url = String((latestInfo && latestInfo.url) ||
      'https://ting-feng16.github.io/closure-pet-web/').trim();
    if (!url) return false;
    try { await require('electron').shell.openExternal(url); } catch (_) {}
    return true;
  });

  ipcMain.handle('update:state', () => ({
    cur: APP_VERSION,
    channel: cfg.updateChannel || 'stable',
    plan: updatePlan,
    phase: updatePhase,
    channels: UPD.CHANNELS,
    names: UPD.CHANNEL_NAMES,
  }));

  ipcMain.handle('update:check', async () => {
    const plan = await checkUpdate();
    return { ok: !!plan, plan };
  });

  ipcMain.handle('update:channel', async (_e, ch) => {
    cfg.updateChannel = UPD.normalizeChannel(ch);
    saveCfg();
    const plan = await checkUpdate();
    return { channel: cfg.updateChannel, plan };
  });

  ipcMain.handle('update:install', async () => {
    if (!updatePlan) return { ok: false, err: '没有可用的更新' };
    try {
      updatePhase = { phase: 'download', got: 0, total: updatePlan.size, err: '' };
      const r = await UPD.prepareUpdate({
        plan: updatePlan,
        dataDir: APP_DATA,
        appDir: path.dirname(process.execPath),
        onProgress: (p) => {
          updatePhase = { phase: p.phase, got: p.got, total: p.total, err: '' };
          if (updateWin && !updateWin.isDestroyed()) {
            try { updateWin.webContents.send('update:progress', p); } catch (_) {}
          }
        },
      });
      updatePhase = { phase: 'ready', got: 0, total: 0, err: '' };
      return { ok: true, ...r };
    } catch (err) {
      const msg = String((err && err.message) || err);
      updatePhase = { phase: 'error', got: 0, total: 0, err: msg };
      return { ok: false, err: msg };
    }
  });

  ipcMain.handle('update:apply', async () => {
    if (!UPD.hasPending(APP_DATA)) return { ok: false, err: '还没有下载完成' };
    const r = spawnApplier();
    if (!r.ok) return r;
    setTimeout(() => app.quit(), 500);
    return { ok: true, via: r.via };
  });

  ipcMain.handle('update:cancel', () => {
    UPD.cleanUpdate(APP_DATA);
    updatePhase = { phase: 'idle', got: 0, total: 0, err: '' };
    return true;
  });

  ipcMain.on('win:move', (_e, x, y) => {
    if (!win || win.isDestroyed()) return;
    // 必须显式带宽高：transparent+frameless 窗口在 125% 缩放下调 setPosition
    // 会让 Windows 沿右边缘把宽度一帧一帧撑大（实测每帧 +1px）
    const w = sizeCache ? sizeCache.w : win.getBounds().width;
    const h = sizeCache ? sizeCache.h : win.getBounds().height;
    win.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h });
    cfg.pos = [Math.round(x), Math.round(y)];
  });

  ipcMain.handle('win:place', (_e, x, y) => {
    if (!win) return null;
    win.setPosition(Math.round(x), Math.round(y));
    cfg.pos = win.getPosition();
    return cfg.pos;
  });

  ipcMain.handle('win:scale', (_e, delta) => {
    let s = Math.round((cfg.scale + delta) * 100) / 100;
    s = Math.min(0.90, Math.max(0.25, s));
    cfg.scale = s;
    saveCfg();
    return applyResize(winSize(cfg.form, s));
  });

  ipcMain.handle('win:set-scale', (_e, s) => {
    cfg.scale = Math.min(0.90, Math.max(0.25, s));
    saveCfg();
    return applyResize(winSize(cfg.form, cfg.scale));
  });

  ipcMain.handle('win:size', () => sizeCache);

  ipcMain.handle('win:quit', () => { saveCfg(); app.quit(); });

  ipcMain.handle('win:reset-pos', () => {
    cfg.pos = null;
    const s = winSize(cfg.form, cfg.scale);
    const p = defaultPos(s);
    if (win) win.setBounds({ x: p.x, y: p.y, width: s.w, height: s.h });
    cfg.pos = [p.x, p.y];
    saveCfg();
    return [p.x, p.y];
  });

  ipcMain.handle('win:top', (_e, on) => {
    cfg.top = !!on;
    saveCfg();
    if (win) win.setAlwaysOnTop(cfg.top, 'normal');
    return cfg.top;
  });

  ipcMain.handle('win:through', (_e, on) => {
    passThrough = !!on;
    cfg.through = passThrough;
    saveCfg();
    if (win) win.setIgnoreMouseEvents(passThrough, { forward: true });
    return passThrough;
  });

  ipcMain.handle('win:pos', () => (win ? win.getPosition() : [0, 0]));

  ipcMain.handle('win:screen', () => {
    const d = screen.getPrimaryDisplay();
    return { workArea: d.workArea, scaleFactor: d.scaleFactor };
  });

  ipcMain.handle('menu', async () => { await openMenu(); return true; });

  ipcMain.handle('menu:pick', (_e, id) => { runMenuAction(id); return true; });

  ipcMain.handle('win:perch', async () => { await tryPerch(); return true; });
  ipcMain.handle('win:unanchor', () => { clearAnchor(); return true; });

  ipcMain.on('log', (_e, m) => console.log('[P]', m));

  ipcMain.handle('fs:json', (_e, rel) => {
    try {
      const safe = String(rel).replace(/\.\./g, '');
      const txt = fs.readFileSync(path.join(__dirname, safe), 'utf8').replace(/^\uFEFF/, '');
      return JSON.parse(txt);
    } catch (e) { return null; }
  });

  ipcMain.handle('bubble:show', async (_e, text, durMs) => {
    return showBubble(text, durMs);
  });
}

// ───────── 气泡窗口 ─────────
let bwin = null;
let bubbleHideTimer = null;

function ensureBubble() {
  if (bwin && !bwin.isDestroyed()) return bwin;
  bwin = new BrowserWindow({
    width: 10, height: 10, show: false,
    frame: false, transparent: true, backgroundColor: '#00000000',
    alwaysOnTop: true, skipTaskbar: true, focusable: false,
    hasShadow: false, resizable: false, movable: false, minimizable: false,
    maximizable: false, fullscreenable: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  bwin.setIgnoreMouseEvents(true);
  bwin.setAlwaysOnTop(true, 'normal');
  bwin.loadFile('bubble.html');
  return bwin;
}

async function showBubble(text, durMs, opts) {
  opts = opts || {};
  if (!cfg.bubble || !win || !text) return false;
  const b = ensureBubble();
  if (b.webContents.isLoading()) {
    await new Promise((r) => b.webContents.once('did-finish-load', r));
  }
  try { await b.webContents.executeJavaScript('window.bootReady'); } catch (_) {}

  const pb = win.getBounds();
  const d = screen.getPrimaryDisplay();
  const work = d.workArea;
  const dpr = d.scaleFactor || 1;

  const base = { text, cfg, petW: pb.width, petH: pb.height, screenW: work.width };
  let sz;
  try {
    sz = await b.webContents.executeJavaScript(`window.measure(${JSON.stringify(base)})`);
  } catch (e) { return false; }
  if (!sz) return false;

  const lw = sz.w, lh = sz.h;
  const cx = pb.x + pb.width / 2;
  let left, top, tailUp = false;

  if ((cfg.bubblePos || 'above') !== 'center') {
    const mid = work.x + work.width / 2;
    const ratio = cx < mid ? 0.32 : 0.68;
    left = Math.round(cx - lw * ratio);
    const below = (pb.y - lh - 2) < work.y + 8;
    top = below ? pb.y + pb.height + 2 : pb.y - lh - 2;
    tailUp = below;
  } else {
    left = Math.round(cx - lw / 2);
    top = Math.round(pb.y + pb.height * 0.52 - lh / 2);
    const floor = Math.round(pb.y + pb.height * 0.30);
    top = Math.max(top, floor);
  }

  left = Math.max(work.x + 8, Math.min(left, work.x + work.width - lw - 8));
  top = Math.max(work.y + 8, Math.min(top, work.y + work.height - lh - 8));

  const tailX = Math.round((cx - left) * dpr);
  try {
    await b.webContents.executeJavaScript(`window.draw(${JSON.stringify({ ...base, tailX, tailUp })})`);
  } catch (_) {}

  b.setBounds({ x: left, y: top, width: lw, height: lh });
  if (opts.sticky) {
    try { b.setOpacity(1); } catch (_) {}
    b.showInactive();
    b.setAlwaysOnTop(true, 'normal');
    clearTimeout(bubbleHideTimer);
    return true;
  }
  b.setOpacity(0);
  b.showInactive();
  b.setAlwaysOnTop(true, 'normal');

  // 120ms 淡入
  let op = 0;
  const fadeIn = setInterval(() => {
    if (!b || b.isDestroyed()) { clearInterval(fadeIn); return; }
    op = Math.min(1, op + 0.14);
    try { b.setOpacity(op); } catch (_) {}
    if (op >= 1) clearInterval(fadeIn);
  }, 16);

  clearTimeout(bubbleHideTimer);
  bubbleHideTimer = setTimeout(() => {
    let o = 1;
    const fadeOut = setInterval(() => {
      if (!b || b.isDestroyed()) { clearInterval(fadeOut); return; }
      o = Math.max(0, o - 0.16);
      try { b.setOpacity(o); } catch (_) {}
      if (o <= 0) {
        clearInterval(fadeOut);
        try { b.hide(); } catch (_) {}
      }
    }, 16);
  }, Math.max(1200, durMs || 3000));

  return true;
}

function hideBubbleNow() {
  clearTimeout(bubbleHideTimer);
  if (bwin && !bwin.isDestroyed()) bwin.hide();
}

// ───────── AI 对话：聊天窗 + 流式气泡 ─────────
let chatWin = null;
let lastWeatherText = '';
let streamFlushTimer = null;
let streamLastText = '';
let streamBusy = false;

function aiVars() {
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  return {
    time: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`,
    weather: lastWeatherText || '未知',
    state: (lastState && lastState.form === 'base') ? '基建小人形态' : '立绘形态',
  };
}

function chatSend(channel, payload) {
  if (chatWin && !chatWin.isDestroyed()) {
    try { chatWin.webContents.send(channel, payload); } catch (_) {}
  }
}

// ───────── 语音：把回复念出来 ─────────
let ttsSeq = 0;

// 念之前先洗一遍：去掉括号动作、markdown 和表情，别让她把符号也读出来
function cleanForSpeech(s) {
  let t = String(s || '');
  t = t.replace(/（[^）]{0,40}）/g, '').replace(/\([^)]{0,40}\)/g, '');
  t = t.replace(/[*_`#>~|]/g, '');
  t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');
  t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  t = t.replace(/\s+/g, ' ').trim();
  return t;
}

async function speakReply(text) {
  const t = cfg.tts || {};
  if (!t.enabled) return;
  let say = cleanForSpeech(text);
  if (!say) return;
  const cap = Number(t.maxChars) || 90;
  if (say.length > cap) {
    say = say.slice(0, cap);
    // 尽量断在标点上，别把词咬断
    const p = Math.max(say.lastIndexOf('。'), say.lastIndexOf('！'), say.lastIndexOf('？'), say.lastIndexOf('，'));
    if (p > cap * 0.6) say = say.slice(0, p + 1);
    say += '……';
  }
  const seq = ++ttsSeq;
  try {
    const r = await TTS.synth(say, {
      engine: t.engine, voice: t.voice, rate: t.rate, pitch: t.pitch, gsv: t.gsv,
    });
    if (!r || !r.buf || seq !== ttsSeq) return;
    chatSend('chat:speak', { url: TTS.toDataUrl(r.buf, r.mime), text: say, engine: r.engine });
  } catch (e) {
    chatSend('chat:speak', { error: (e && e.message) || '语音合成失败' });
  }
}

async function openChat() {
  if (chatWin && !chatWin.isDestroyed()) {
    chatWin.show();
    chatWin.focus();
    chatSend('chat:focus', true);
    return chatWin;
  }
  chatWin = new BrowserWindow({
    width: 430, height: 580,
    minWidth: 360, minHeight: 420,
    show: false, frame: false, backgroundColor: '#141018',
    resizable: true, minimizable: true, maximizable: false, skipTaskbar: false,
    title: '可露希尔',
    webPreferences: {
      preload: path.join(__dirname, 'chat-preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  await new Promise((resolve) => {
    chatWin.webContents.once('did-finish-load', resolve);
    chatWin.loadFile('chat.html');
  });
  chatWin.show();
  chatWin.focus();
  chatWin.on('closed', () => { chatWin = null; });
  return chatWin;
}

function streamBubbleTick() {
  if (streamFlushTimer) return;
  streamFlushTimer = setTimeout(() => {
    streamFlushTimer = null;
    if (!streamLastText) return;
    showBubble(streamLastText, 0, { sticky: true });
  }, 150);
}

async function aiSend(userText) {
  if (streamBusy) return { ok: false, error: '上一句还没说完，稍等一下' };
  const text = String(userText || '').trim();
  if (!text) return { ok: false, error: '空消息' };

  const aiCfg = effectiveAiCfg();
  if (!aiCfg.enabled) return { ok: false, error: 'AI 功能已关闭' };

  streamBusy = true;
  streamLastText = '';
  aiAbort = new AbortController();

  if (!chatWin || chatWin.isDestroyed()) await openChat();
  chatSend('chat:user', text);
  if (win && !win.isDestroyed()) win.webContents.send('ai:state', 'thinking');

  try {
    const r = await AI.send({
      cfg: { ai: aiCfg },
      memory: aiMemory,
      userText: text,
      vars: aiVars(),
      signal: aiAbort.signal,
      onDelta: (d, full) => {
        streamLastText = full;
        chatSend('chat:delta', { delta: d, full });
        streamBubbleTick();
      },
    });

    const mirror = !(cfg.ai && cfg.ai.window && cfg.ai.window.bubbleMirror === false);
    if (r.text && mirror) {
      const chars = r.text.replace(/\s/g, '').length;
      const dur = Math.min(24000, Math.max(3600, chars * 110));
      showBubble(r.text, dur);
    }
    chatSend('chat:done', {
      text: r.text,
      usage: { prompt: r.promptTokens, completion: r.completionTokens, cost: r.costCny, profile: r.profile },
    });
    if (win && !win.isDestroyed()) win.webContents.send('ai:state', 'idle');
    speakReply(r.text);
    return { ok: true, text: r.text, usage: { prompt: r.promptTokens, completion: r.completionTokens, cost: r.costCny } };
  } catch (e) {
    const msg = (e && e.name === 'AbortError') ? '已取消' : ((e && e.message) || '未知错误');
    chatSend('chat:error', { error: msg, code: (e && e.code) || '' });
    if (win && !win.isDestroyed()) win.webContents.send('ai:state', 'idle');
    return { ok: false, error: msg, code: (e && e.code) || '' };
  } finally {
    streamBusy = false;
    aiAbort = null;
    streamLastText = '';
  }
}

async function aiTest(profile) {
  const p = { ...(profile || {}) };
  if (!p.apiKey) {
    const secrets = loadSecrets();
    p.apiKey = secrets[p.id] || '';
  }
  try {
    const r = await AI.testConnection({
      baseUrl: p.baseUrl,
      apiKey: p.apiKey,
      model: p.model,
    });
    return { ok: true, reply: String(r.text || '').slice(0, 40) };
  } catch (e) {
    return { ok: false, error: (e && e.message) || '失败', code: (e && e.code) || '', detail: (e && e.detail) || '' };
  }
}

// ───────── 窗沿站立：常驻 pwsh 探针枚举 Win32 窗口 ─────────
let probe = null;
let pbuf = '';
let probeDownUntil = 0;
const pq = [];

function probeEnv() {
  const sys = process.env.SystemRoot || 'C:\\Windows';
  const extra = [
    path.join(sys, 'System32'),
    path.join(sys, 'System32', 'Wbem'),
    path.join(sys, 'System32', 'WindowsPowerShell', 'v1.0'),
  ];
  return Object.assign({}, process.env, { PATH: (process.env.PATH || '') + ';' + extra.join(';') });
}

function ensureProbe() {
  if (probe && probe.exitCode === null && !probe.killed) return;
  if (Date.now() < probeDownUntil) return;
  if (!PS_EXE) {
    // 找不到任何 PowerShell，窗沿功能静默关闭，不弹窗
    probeDownUntil = Date.now() + 10 * 60 * 1000;
    console.log('PROBE_SKIP 没有可用的 PowerShell');
    return;
  }
  let child = null;
  try {
    const psArgs = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'winprobe.ps1')];
    if (!hasPwsh) psArgs.unshift('-WindowStyle', 'Hidden');
    child = spawn(PS_EXE, psArgs, { windowsHide: true, env: probeEnv() });
    probe = child;
    // 必须先挂 error，否则 spawn 失败会变成未捕获异常直接把程序弹崩
    child.on('error', (e) => {
      console.log('PROBE_ERR', e.message);
      if (probe === child) probe = null;
      probeDownUntil = Date.now() + 5 * 60 * 1000;
    });
    child.on('exit', () => { if (probe === child) probe = null; });
    if (child.stdout) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (d) => {
        pbuf += d;
        let i;
        while ((i = pbuf.indexOf('\n')) >= 0) {
          const line = pbuf.slice(0, i).trim();
          pbuf = pbuf.slice(i + 1);
          const cb = pq.shift();
          if (cb) {
            try { cb(line && line !== 'null' ? JSON.parse(line) : null); } catch (_) { cb(null); }
          }
        }
      });
      child.stdout.on('error', () => {});
    }
    if (child.stdin) child.stdin.on('error', () => {});
  } catch (e) {
    console.log('PROBE_SPAWN_FAIL', e.message);
    if (probe === child) probe = null;
    probeDownUntil = Date.now() + 5 * 60 * 1000;
  }
}

function probeSend(cmd) {
  ensureProbe();
  if (!probe) return Promise.resolve(null);
  return new Promise((res) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; res(null); } }, 1200);
    pq.push((v) => { if (!done) { done = true; clearTimeout(t); res(v); } });
    try { probe.stdin.write(cmd + '\n'); } catch (_) { done = true; clearTimeout(t); res(null); }
  });
}

const probeAt = (x, y) =>
  probeSend(`${Math.round(x)} ${Math.round(y)} ${process.pid}${process.env.PROBE_SELF ? ' all' : ''}`);
const probeRect = (hwnd) => probeSend(`h ${hwnd}`);

let anchor = null;

function pushAnchor() {
  if (!win || win.isDestroyed()) return;
  if (!anchor) { win.webContents.send('anchor', { active: false }); return; }
  const b = win.getBounds();
  const lo = Math.round(anchor.rect[0]) - 8;
  const hi = Math.round(anchor.rect[2]) - b.width + 8;
  win.webContents.send('anchor', {
    active: true,
    lo: Math.min(lo, hi),
    hi: Math.max(lo, hi),
    ground: Math.round(anchor.rect[1] + anchor.dy),
    mode: anchor.mode,
    x: b.x,
    y: b.y,
  });
}

async function tryPerch() {
  if (!win || win.isDestroyed() || cfg.form !== 'base') return;
  const b = win.getBounds();
  const body = bodySize(cfg.form, cfg.scale);
  const gap = footGap(cfg.form, body, 'base_idle');
  const cx = b.x + b.width / 2;
  const feet = b.y + b.height - gap;

  // 先探脚下 12px：站着的时候身体中心其实已经在窗口上方了
  let hit = await probeAt(cx, feet + 12);
  let mode = null;
  if (hit) {
    const t = hit.rect[1];
    mode = (feet - t >= -50 && feet - t <= 110) ? 'stand' : 'sit';
  } else {
    hit = await probeAt(cx, b.y + b.height / 2);
    if (hit) mode = 'sit';
  }
  if (!hit) { anchor = null; pushAnchor(); return; }

  // probe 是异步的，期间窗口可能被漫游挪过，这里重新取一次真实位置
  const b2 = win.getBounds();
  const t = hit.rect[1];
  // stand 用 +5：窗口外框含不可见的阴影/边框，稍微压下去才像真踩在上面
  const dy = mode === 'stand' ? gap - b2.height + 5 : b2.y - t;
  const ny = Math.round(t + dy);
  win.setBounds({ x: b2.x, y: ny, width: b2.width, height: b2.height });
  cfg.pos = [b2.x, ny];
  anchor = { hwnd: hit.hwnd, rect: hit.rect, dy, mode };
  pushAnchor();
  saveCfg();
}

function clearAnchor() {
  anchor = null;
  pushAnchor();
}

// 跟着窗口走：被拖动就跟着，被关掉就掉回桌面
setInterval(async () => {
  if (!anchor || !win || win.isDestroyed()) return;
  const r = await probeRect(anchor.hwnd);
  if (!r || !r.rect) { anchor = null; pushAnchor(); return; }
  const [nl, nt] = r.rect;
  const [ol, ot] = anchor.rect;
  if (nl !== ol || nt !== ot) {
    const b = win.getBounds();
    win.setBounds({ x: b.x + (nl - ol), y: Math.round(nt + anchor.dy), width: b.width, height: b.height });
    anchor.rect = r.rect;
    cfg.pos = win.getPosition();
    pushAnchor();
  }
}, 600);

// ───────── 深色右键菜单（自绘窗口，替代白色原生菜单）─────────
let menuWin = null;
let menuAnchor = { x: 0, y: 0 };

function buildMenuItems() {
  const pct = Math.round(cfg.scale * 100);
  return [
    { id: 'chat', label: '和可露希尔说话', k: 'Ctrl+Alt+C' },
    { type: 'sep' },
    { type: 'head', label: '形态' },
    { id: 'form:skin', label: '原版立绘', checked: cfg.form === 'skin' },
    { id: 'form:base', label: '基建小人', checked: cfg.form === 'base' },
    { type: 'sep' },
    { type: 'head', label: '情绪' },
    { id: 'mood:idle', label: '普通', checked: false },
    { id: 'mood:sad', label: '难过', checked: false },
    { id: 'mood:think', label: '思考', checked: false },
    { type: 'sep' },
    { id: 'scale:up', label: '放大', k: pct + '%' },
    { id: 'scale:down', label: '缩小', k: pct + '%' },
    { type: 'sep' },
    { id: 'toggle:through', label: '鼠标穿透', checked: passThrough },
    { id: 'toggle:top', label: '窗口置顶', checked: !!cfg.top },
    { id: 'panel', label: '控制面板…' },
    { type: 'sep' },
    { id: 'reset', label: '重置位置' },
    { id: 'quit', label: '退出' },
  ];
}

async function openMenu() {
  menuAnchor = screen.getCursorScreenPoint();
  if (menuWin && !menuWin.isDestroyed()) {
    try { await menuWin.webContents.executeJavaScript(`window.initMenu(${JSON.stringify(buildMenuItems())})`); } catch (_) {}
    positionMenu(menuWin.getBounds().width, menuWin.getBounds().height);
    menuWin.showInactive();
    menuWin.focus();
    return;
  }
  menuWin = new BrowserWindow({
    width: 190, height: 320, show: false,
    frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, hasShadow: false, skipTaskbar: true,
    minimizable: false, maximizable: false, fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'menu-preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  await new Promise((r) => { menuWin.webContents.once('did-finish-load', r); menuWin.loadFile('menu.html'); });
  let sz = { w: 190, h: 320 };
  try {
    sz = await menuWin.webContents.executeJavaScript(`window.initMenu(${JSON.stringify(buildMenuItems())})`);
  } catch (_) {}
  positionMenu(sz.w, sz.h);
  menuWin.showInactive();
  menuWin.focus();
  menuWin.on('blur', () => { if (menuWin && !menuWin.isDestroyed()) menuWin.hide(); });
  menuWin.on('closed', () => { menuWin = null; });
}

function positionMenu(w, h) {
  if (!menuWin) return;
  const d = screen.getDisplayNearestPoint(menuAnchor);
  const wa = d.workArea;
  let x = menuAnchor.x, y = menuAnchor.y;
  if (x + w + 4 > wa.x + wa.width) x = wa.x + wa.width - w - 4;
  if (y + h + 4 > wa.y + wa.height) y = wa.y + wa.height - h - 4;
  menuWin.setBounds({ x: Math.max(wa.x, x), y: Math.max(wa.y, y), width: w, height: h });
}

function runMenuAction(id) {
  if (menuWin && !menuWin.isDestroyed()) menuWin.hide();
  if (!win || win.isDestroyed()) return;
  const [kind, arg] = String(id).split(':');
  if (kind === 'form') { setForm(arg); return; }
  if (kind === 'mood') { win.webContents.send('cmd', { type: 'mood', v: arg }); return; }
  if (kind === 'scale') {
    cfg.scale = arg === 'up'
      ? Math.min(0.9, cfg.scale + 0.05)
      : Math.max(0.25, cfg.scale - 0.05);
    saveCfg();
    win.webContents.send('resized', applyResize(winSize(cfg.form, cfg.scale)));
    return;
  }
  if (kind === 'toggle') {
    if (arg === 'through') {
      passThrough = !passThrough;
      cfg.through = passThrough;
      win.setIgnoreMouseEvents(passThrough, { forward: true });
      win.webContents.send('through', passThrough);
      saveCfg();
    } else if (arg === 'top') {
      cfg.top = !cfg.top;
      win.setAlwaysOnTop(!!cfg.top, 'normal');
      saveCfg();
    }
    return;
  }
  if (kind === 'chat') { openChat(); return; }
  if (kind === 'panel') { openPanel(); return; }
  if (kind === 'reset') {
    const s = winSize(cfg.form, cfg.scale);
    const p = defaultPos(s);
    win.setBounds({ x: p.x, y: p.y, width: s.w, height: s.h });
    cfg.pos = [p.x, p.y];
    saveCfg();
    win.webContents.send('resized', { scale: cfg.scale, x: p.x, y: p.y });
    return;
  }
  if (kind === 'quit') { saveCfg(); app.quit(); }
}

// ───────── 控制面板 ─────────
let panelWin = null;

function openPanel() {
  if (panelWin && !panelWin.isDestroyed()) {
    panelWin.show(); panelWin.focus(); return;
  }
  panelWin = new BrowserWindow({
    width: 392, height: 428, frame: false, transparent: true,
    backgroundColor: '#00000000', resizable: false, hasShadow: true,
    title: '可露希尔 · 控制面板', skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  panelWin.setMenuBarVisibility(false);
  panelWin.loadFile('panel.html');
  panelWin.setAlwaysOnTop(true, 'normal');
  panelWin.on('closed', () => { panelWin = null; });
}

// ───────── 硬件挂牌 ─────────
let plateWin = null;
let plateTimer = null;
let platePosTimer = null;

let lastCpuTimes = os.cpus().map((c) => c.times);

function cpuPercent() {
  const now = os.cpus().map((c) => c.times);
  let idle = 0, total = 0;
  now.forEach((t, i) => {
    const p = lastCpuTimes[i] || t;
    idle += t.idle - p.idle;
    total += (t.user + t.nice + t.sys + t.idle + t.irq)
      - (p.user + p.nice + p.sys + p.idle + p.irq);
  });
  lastCpuTimes = now;
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (1 - idle / total) * 100));
}

const levelColor = (v) => (v >= 85 ? '#ff5d73' : (v >= 60 ? '#ffd166' : '#7ee787'));

function gpuPercent() {
  return new Promise((res) => {
    execFile('nvidia-smi',
      ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'],
      { timeout: 2000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout || !String(stdout).trim()) return res(null);
        const v = parseFloat(String(stdout).trim().split(/\r?\n/)[0]);
        res(Number.isFinite(v) ? v : null);
      });
  });
}

async function sampleSegs() {
  const segs = [];
  const cpu = cpuPercent();
  const mem = (1 - os.freemem() / os.totalmem()) * 100;
  segs.push({ name: 'CPU', val: `${cpu.toFixed(0)}%`, color: '#b98cff', level: levelColor(cpu) });
  segs.push({ name: 'MEM', val: `${mem.toFixed(0)}%`, color: '#ffd166', level: levelColor(mem) });
  const gpu = await gpuPercent();
  if (gpu !== null) {
    segs.push({ name: 'GPU', val: `${gpu.toFixed(0)}%`, color: '#ff6b7a', level: levelColor(gpu) });
  }
  return segs;
}

function openPlate() {
  if (plateWin && !plateWin.isDestroyed()) return;
  plateWin = new BrowserWindow({
    width: 12, height: 12, frame: false, transparent: true, resizable: false,
    skipTaskbar: true, focusable: false, hasShadow: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  plateWin.setIgnoreMouseEvents(true);
  plateWin.setAlwaysOnTop(true, 'normal');
  plateWin.loadFile('plate.html');
  plateWin.on('closed', () => { plateWin = null; });
}

async function refreshPlate() {
  if (!plateWin || plateWin.isDestroyed() || !cfg.plate) return;
  const segs = await sampleSegs();
  let size = null;
  try {
    size = await plateWin.webContents.executeJavaScript(
      `window.renderPlate(${JSON.stringify(segs)})`
    );
  } catch (_) { return; }
  if (!size || !size.w) return;
  positionPlate(size.w, size.h);
}

function positionPlate(w, h) {
  if (!plateWin || plateWin.isDestroyed() || !win || win.isDestroyed()) return;
  const pet = win.getBounds();
  const wa = screen.getDisplayMatching(pet).workArea;
  let left = Math.round(pet.x + pet.width / 2 - w / 2);
  left = Math.max(wa.x + 8, Math.min(left, wa.x + wa.width - w - 8));
  let top = pet.y + pet.height + 2;
  if (top + h > wa.y + wa.height - 2) top = pet.y + pet.height - h - 2;
  top = Math.max(wa.y + 8, Math.min(top, wa.y + wa.height - h - 8));
  plateWin.setBounds({ x: left, y: top, width: w, height: h });
  if (!plateWin.isVisible()) plateWin.showInactive();
}

function startPlate() {
  if (!cfg.plate) { stopPlate(); return; }
  openPlate();
  if (!plateTimer) plateTimer = setInterval(refreshPlate, 2000);
  if (!platePosTimer) {
    platePosTimer = setInterval(() => {
      if (!plateWin || plateWin.isDestroyed() || !plateWin.isVisible()) return;
      const b = plateWin.getBounds();
      positionPlate(b.width, b.height);
    }, 250);
  }
  setTimeout(refreshPlate, 600);
}

function stopPlate() {
  if (plateTimer) { clearInterval(plateTimer); plateTimer = null; }
  if (platePosTimer) { clearInterval(platePosTimer); platePosTimer = null; }
  if (plateWin && !plateWin.isDestroyed()) plateWin.close();
  plateWin = null;
}

// ───────── 天气 ─────────
const WEATHER_ZH = {
  sunny: '晴', clear: '晴', 'partly cloudy': '多云', cloudy: '多云', overcast: '阴',
  mist: '薄雾', fog: '雾', haze: '霾', 'patchy rain nearby': '周边有雨',
  'patchy rain possible': '可能有雨', 'light rain': '小雨', 'light rain shower': '阵雨',
  'moderate rain': '中雨', 'heavy rain': '大雨', rain: '雨', 'light drizzle': '毛毛雨',
  'patchy light drizzle': '零星毛毛雨', 'patchy light rain': '零星小雨',
  'thundery outbreaks possible': '可能有雷阵雨', 'light snow': '小雪',
  'moderate snow': '中雪', 'heavy snow': '大雪', snow: '雪', blizzard: '暴雪',
  sleet: '雨夹雪', 'light freezing rain': '冻雨', 'patchy snow nearby': '周边有雪', windy: '大风',
};

function weatherZh(desc) {
  const d = String(desc || '').trim().toLowerCase();
  if (WEATHER_ZH[d]) return WEATHER_ZH[d];
  const kk = [['thunder', '雷阵雨'], ['snow', '雪'], ['sleet', '雨夹雪'], ['drizzle', '毛毛雨'],
    ['rain', '雨'], ['fog', '雾'], ['mist', '薄雾'], ['haze', '霾'], ['cloud', '多云'],
    ['sunny', '晴'], ['clear', '晴']];
  for (const [k, v] of kk) if (d.includes(k)) return v;
  return desc;
}

async function fetchWeather(force) {
  if (!cfg.weather && !force) return null;
  const today = new Date().toISOString().slice(0, 10);
  if (!force && cfg.weatherDate === today) return null;
  const city = String(cfg.city || '泉州').trim();
  try {
    const r = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1&lang=zh`, {
      headers: { 'User-Agent': 'curl/8.0' },
      signal: AbortSignal.timeout(12000),
    });
    const d = await r.json();
    const cur = d.current_condition[0];
    const desc = weatherZh((cur.lang_zh && cur.lang_zh[0] && cur.lang_zh[0].value) || (cur.weatherDesc && cur.weatherDesc[0] && cur.weatherDesc[0].value) || '');
    const temp = cur.temp_C;
    cfg.weatherDate = today;
    saveCfg();
    return `${city}今天${desc}，现在 ${temp} 度。`;
  } catch (_) {
    return null;
  }
}

// 启动后 6 秒试着播一次天气
function scheduleWeather() {
  setTimeout(async () => {
    const t = await fetchWeather(false);
    if (t) lastWeatherText = t;
    if (t && win && !win.isDestroyed()) win.webContents.send('weather', t);
  }, 6000);
}

// ───────── 版本更新检测（多通道 + 增量） ─────────
const APP_VERSION = app.getVersion();  // 读 package.json，避免版本号写死漏改
let latestInfo = null;    // 发布页链接等
let updatePlan = null;    // 当前可用的更新方案
let updatePhase = { phase: 'idle', got: 0, total: 0, err: '' };

const cmpVer = UPD.cmpVer;

async function checkUpdate() {
  if (!cfg.updateChannel) cfg.updateChannel = 'stable';
  const info = await UPD.fetchChannel({
    channel: cfg.updateChannel,
    base: cfg.updateBase || undefined,
    localJsonPath: path.join(__dirname, 'version.json'),
  });
  if (!info.ok) return null;
  const plan = UPD.planUpdate(info, APP_VERSION);
  if (!plan) { updatePlan = null; return null; }
  updatePlan = plan;
  latestInfo = {
    latest: info.latest,
    url: (info.full && info.full.url) || '',
    notes: info.notes,
    date: info.date,
  };
  showUpdateWindow(plan);
  return plan;
}

let updateWin = null;

function showUpdateWindow(plan) {
  if (updateWin && !updateWin.isDestroyed()) { updateWin.show(); return; }
  const q = new URLSearchParams({
    cur: APP_VERSION,
    lat: String(plan.version || ''),
    notes: String(plan.notes || ''),
    date: String(plan.date || ''),
    mode: String(plan.mode || 'patch'),
    size: String(plan.size || 0),
    ch: String(plan.channel || ''),
  });
  updateWin = new BrowserWindow({
    width: 412, height: 344, frame: false, transparent: true,
    backgroundColor: '#00000000', resizable: false, hasShadow: true,
    skipTaskbar: false, title: '检测到新版本',
    webPreferences: {
      preload: path.join(__dirname, 'update-preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  updateWin.loadFile('update.html', { search: q.toString() });
  updateWin.setAlwaysOnTop(true, 'normal');
  updateWin.on('closed', () => { updateWin = null; });
}

// 没有启动器时退回的 PowerShell 补装脚本
function buildApplyScript() {
  return [
    'param([string]$AppDir)',
    "$ErrorActionPreference = 'SilentlyContinue'",
    'Start-Sleep -Milliseconds 1500',
    "$u = Join-Path $env:APPDATA 'ClosurePetWeb\\update'",
    "$staging = Join-Path $u 'staging'",
    "$root = ''",
    '$del = @()',
    "Get-Content -LiteralPath (Join-Path $u 'pending.txt') -Encoding UTF8 | ForEach-Object {",
    "  if ($_ -like 'root=*') { $root = $_.Substring(5) }",
    "  elseif ($_ -like 'delete=*') { $del += $_.Substring(7) }",
    '}',
    'if ($root) { $src = Join-Path $staging $root } else { $src = $staging }',
    'if (Test-Path -LiteralPath $src) {',
    "  Copy-Item -Path (Join-Path $src '*') -Destination $AppDir -Recurse -Force",
    '  foreach ($d in $del) {',
    '    $p = Join-Path $AppDir $d',
    '    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force -Recurse }',
    '  }',
    '}',
    'Remove-Item -LiteralPath $u -Recurse -Force',
    "Start-Process -FilePath (Join-Path $AppDir '可露希尔桌宠.exe')",
  ].join('\n');
}

// 拉起"安装器"：优先启动器，没有就退回 PowerShell
function spawnApplier() {
  const appDir = path.dirname(process.execPath);
  const launcher = path.join(appDir, '可露希尔启动器.exe');
  if (fs.existsSync(launcher)) {
    try {
      spawn(launcher, [], { detached: true, stdio: 'ignore', cwd: appDir }).unref();
      return { ok: true, via: 'launcher' };
    } catch (_) {}
  }
  if (!PS_EXE) return { ok: false, err: '找不到启动器，也没有可用的 PowerShell' };
  try {
    const ps1 = path.join(APP_DATA, 'apply.ps1');
    fs.writeFileSync(ps1, '\uFEFF' + buildApplyScript(), 'utf8');
    spawn(PS_EXE, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps1, '-AppDir', appDir],
      { detached: true, stdio: 'ignore' }).unref();
    return { ok: true, via: 'powershell' };
  } catch (e) {
    return { ok: false, err: String((e && e.message) || e) };
  }
}

// ───────── 闹钟 ─────────
function checkAlarms() {
  const list = cfg.alarms || [];
  if (!list.length) return;
  const now = new Date();
  const hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  let changed = false;
  for (const a of list) {
    if (a.t !== hm || a.last === today) continue;
    if (a.enabled === false) continue;
    a.last = today;
    changed = true;
    if (!a.daily) a.enabled = false;
    if (win && !win.isDestroyed()) {
      win.webContents.send('alarm', {
        text: `${(a.text || '时间到了').trim()}，博士。现在 ${hm} 了。`,
      });
    }
  }
  if (changed) saveCfg();
}

// 底边锚定缩放：水平居中、底边不动（对齐原版滚轮缩放手感）
function applyResize(ns) {
  if (!win) return { scale: cfg.scale, x: 0, y: 0 };
  const b = win.getBounds();
  const nx = Math.round(b.x + (b.width - ns.w) / 2);
  const ny = Math.round(b.y + (b.height - ns.h));
  win.setBounds({ x: nx, y: ny, width: ns.w, height: ns.h });
  sizeCache = ns;
  cfg.pos = [nx, ny];
  saveCfg();
  return { scale: cfg.scale, x: nx, y: ny, w: ns.w, h: ns.h };
}

// 鼠标位置广播：渲染层算视线跟随（33ms 一次，和原版 _tick_motion 同频）
setInterval(() => {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  if (!cfg.follow) return;
  try { win.webContents.send('cursor', screen.getCursorScreenPoint()); } catch (_) {}
}, 33);

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { globalShortcut.unregisterAll(); saveCfg(); });