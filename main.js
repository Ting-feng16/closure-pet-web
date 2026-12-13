const { app, BrowserWindow, ipcMain, screen, Tray, Menu, globalShortcut, nativeImage, session, desktopCapturer, safeStorage, dialog } = require('electron');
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
    win.setAlwaysOnTop(true, 'screen-saver');
    setTimeout(() => {
      try { win.setAlwaysOnTop(cfg.top !== false, 'screen-saver'); } catch (_) {}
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
      // 首次启动不预填路径：没装本地模型的人直接用云端音色，
      // 装了的人到面板「声音 → 本地模型」里指定一次即可
      root: '',
      python: '',
      port: 9880,
      ref: '',
      refText: '',
      autoStart: false,
    },
  },
};

let cfg = { ...DEFAULTS };
let lastState = { fps: 0, form: 'base' };
try {
  Object.assign(cfg, JSON.parse(fs.readFileSync(CFG_PATH, 'utf8')));
} catch (_) {}
cfg.tts = Object.assign({}, DEFAULTS.tts, cfg.tts || {});
// 只发布正式版：老配置里残留的 beta/dev 一律纠正回 stable
cfg.updateChannel = 'stable';
// 窗口置顶开关已移除，固定置顶，免得被别的窗口压住
cfg.top = true;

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

  // screen-saver 层级：能压过普通窗口和绝大多数窗口化/无边框全屏的游戏。
  // （早前注释说这一层不接收鼠标，实测点击、拖动都正常，故升到这一级）
  const applyTop = () => {
    if (!win || win.isDestroyed()) return;
    if (cfg.top) win.setAlwaysOnTop(true, 'screen-saver');
    else win.setAlwaysOnTop(false);
  };
  applyTop();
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
  win.on('show', () => { sendPause(false); setTimeout(applyTop, 100); });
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

  // 开机动画已移植到菜单（board.html 首次打开时播放）
  createWindow();
  setupIpc();
  setupTray();
  setupHotkey();
  scheduleWeather();
  setTimeout(startPlate, 2500);
  setInterval(checkAlarms, 20000);
  setInterval(usageTick, 5000);
  if (cfg.lyric !== false) setTimeout(startSmtc, 1200);

  // 本地语音模型加载要半分钟，开机就让它先热起来，别等第一句话
  if (cfg.tts && cfg.tts.engine === 'gsv') {
    setTimeout(() => { try { TTS.GSV.ensure(cfg.tts.gsv || {}); } catch (_) {} }, 4000);
  }
  // 启动 8 秒后查一次更新（之后每 6 小时一次）
  setTimeout(checkUpdate, 8000);
  setInterval(checkUpdate, 6 * 3600 * 1000);
  if (process.env.PBOARD) {
    setTimeout(() => { try { openBoard(); console.log('PBOARD OK'); } catch (e) { console.log('PBOARD_ERR', e && e.message); } }, 2600);
    if (process.env.P2PAGE) {
      setTimeout(() => {
        const pg = process.env.P2PAGE;
        const js = 'showPage2();(function(){var m={form:0,look:1,interact:2,voice:3,alarm:4,weather:5,ai:6,update:7};' +
          'var n=document.querySelectorAll("#p2Nav .nv");var i=m["' + pg + '"];if(i!=null)n[i].click();})()';
        boardWin.webContents.executeJavaScript(js).then(() => console.log('P2PAGE OK', pg)).catch((e) => console.log('P2PAGE_ERR', e && e.message));
      }, 4200);
    }
    if (process.env.PCLICK) {
      setTimeout(() => {
        boardWin.webContents.executeJavaScript('document.querySelector("' + process.env.PCLICK + '").click()')
          .then(() => console.log('PCLICK OK')).catch((e) => console.log('PCLICK_ERR', e && e.message));
      }, 4200);
    }
    if (process.env.PESC) {
      setTimeout(async () => {
        try {
          const r = await boardWin.webContents.executeJavaScript(
            '(function(){var o=document.querySelector(".ope");o.click();' +
            'var a=document.getElementById("pg2").classList.contains("on");' +
            'window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));' +
            'var b=document.getElementById("pg2").classList.contains("on");' +
            'return {opened:a,afterEsc:b};})()');
          console.log('PESC', JSON.stringify(r));
        } catch (e) { console.log('PESC_ERR', e && e.message); }
      }, 4200);
    }
    if (process.env.PBOOTSHOT) {
      setTimeout(async () => {
        try {
          const img = await boardWin.webContents.capturePage();
          require('fs').writeFileSync(require('path').join(process.env.TEMP, 'board_boot.png'), img.toPNG());
          console.log('PBOOTSHOT OK');
        } catch (e) { console.log('PBOOTSHOT_ERR', e && e.message); }
      }, 5600);
    }
    if (process.env.PBOOT2) {
      setTimeout(async () => {
        try {
          boardWin.close();
          await new Promise((r) => setTimeout(r, 1200));
          const w = openBoard();
          await new Promise((r) => setTimeout(r, 2600));
          const s = await w.webContents.executeJavaScript('location.search');
          console.log('SECOND_OPEN_SEARCH', JSON.stringify(s));
          const img = await w.webContents.capturePage();
          require('fs').writeFileSync(require('path').join(process.env.TEMP, 'boot_2nd.png'), img.toPNG());
        } catch (e) { console.log('PBOOT2_ERR', e && e.message); }
      }, 9500);
    }
    if (process.env.PSEND) {
      setTimeout(() => {
        const t = JSON.stringify(process.env.PSEND);
        const js = '(function(){var i=document.querySelector("#c3In");if(!i)return "noinput";i.value=' + t +
          ';document.querySelector("#c3Send").click();return "sent";})()';
        boardWin.webContents.executeJavaScript(js).then((r) => console.log('PSEND', r)).catch((e) => console.log('PSEND_ERR', e && e.message));
      }, 6200);
    }
    setTimeout(async () => {
      try {
        const img = await boardWin.webContents.capturePage();
        const nm = process.env.P2PAGE ? ('board_p2_' + process.env.P2PAGE + '.png') : (process.env.PCLICK ? 'board_click.png' : 'board_win.png');
        require('fs').writeFileSync(require('path').join(process.env.TEMP, nm), img.toPNG());
        console.log('PBOARD_SHOT', nm, JSON.stringify(img.getSize()));
      } catch (e) { console.log('PBOARD_SHOT_ERR', e && e.message); }
    }, process.env.PSEND ? 20000 : ((process.env.P2PAGE || process.env.PCLICK) ? 8600 : (process.env.PBOOTSHOT ? 11000 : 7000)));
  }
  if (process.env.PFEEDBACK) {
    setTimeout(() => { try { openFeedback(); } catch (_) {} }, 2400);
    setTimeout(async () => {
      try {
        const img = await fbWin.webContents.capturePage();
        fs.writeFileSync(path.join(process.env.TEMP, 'feedback_win.png'), img.toPNG());
      } catch (_) {}
    }, 6500);
  }
  if (process.env.PMUSIC) {
    setTimeout(() => { try { openMusic(); console.log('PMUSIC OK'); } catch (e) { console.log('PMUSIC_ERR', e && e.message); } }, 2500);
  }
  if (process.env.PLYRIC) {
    setTimeout(async () => {
      try {
        const r = await LYRIC.resolve('起风了', '买辣椒也用券', 325000);
        np = { app: 'com.netease.cloudmusic', title: '起风了', artist: '买辣椒也用券', album: '', status: 'Playing', pos: 30, end: 325, ts: Date.now() };
        npKey = '起风了\u0001买辣椒也用券';
        lyricLines = (r && r.lines) || [];
        lyricStatus = lyricLines.length ? 'ok' : 'nolyric';
        lyricTL.start(npKey, 325);
        lyricTL.offset = 30;
        lyricTL.startAt = Date.now();
        openLyric();
        pushLyricState(true);
        console.log('PLYRIC OK', lyricLines.length);
      } catch (e) { console.log('PLYRIC_ERR', e && e.message); }
    }, 2200);
    setTimeout(async () => {
      try {
        const img = await lyricWin.webContents.capturePage();
        fs.writeFileSync(path.join(process.env.TEMP, 'lyric_win.png'), img.toPNG());
        console.log('PLYRIC_SHOT', JSON.stringify(img.getSize()));
      } catch (e) { console.log('PLYRIC_SHOT_ERR', e && e.message); }
    }, 8000);
  }
  if (process.env.PCTRL) {
    setTimeout(() => { try { toggleControlMode(); console.log('PCTRL OK'); } catch (e) { console.log('PCTRL_ERR', e && e.message); } }, 3000);
  }
  if (process.env.PSHOT) {
    setTimeout(async () => {
      try {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(process.env.TEMP, 'pet_page.png'), img.toPNG());
        console.log('PSHOT OK', JSON.stringify(img.getSize()));
      } catch (e) { console.log('PSHOT_ERR', e && e.message); }
    }, 5000);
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
          const pb = (boardWin && !boardWin.isDestroyed()) ? boardWin.getBounds() : { x: 0, y: 0 };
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
  try { globalShortcut.register('Control+Alt+B', () => { openBoard(); }); } catch (_) {}
  // 桌面歌词开关
  try { globalShortcut.register('Control+Alt+L', () => { toggleLyric(); }); } catch (_) {}
  // 控制干员：切换「选中 → WASD 走动」
  try {
    globalShortcut.register('Control+Alt+G', () => { toggleControlMode(); });
    console.log('HK_CTRLW', globalShortcut.isRegistered('Control+Alt+G'));
  } catch (e) { console.log('HK_CTRLW_ERR', e && e.message); }
}

// 把键盘焦点真正压到桌宠窗口上（WASD 才收得到）
function focusPet() {
  if (!win || win.isDestroyed()) return;
  try {
    // 快捷键回调本身算"用户输入"，Windows 会放行；把窗口临时变回普通窗口再 focus
    win.setAlwaysOnTop(false);
    win.setSkipTaskbar(false);
    win.show();
    win.moveTop();
    win.focus();
    win.webContents.focus();
    win.setSkipTaskbar(true);
    win.setAlwaysOnTop(!!cfg.top, 'screen-saver');
    setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      try { win.focus(); win.webContents.focus(); } catch (_) {}
    }, 260);
  } catch (_) {}
  try { app.focus({ steal: true }); } catch (_) {}
}

function toggleControlMode() {
  if (!win || win.isDestroyed()) return;
  if (cfg.form !== 'base') setForm('base');
  focusPet();
  win.webContents.send('cmd', { type: 'controlToggle' });
}

function setupTray() {
  const iconPath = path.join(__dirname, 'assets', 'res', 'icon.png');
  let img = nativeImage.createFromPath(iconPath);
  if (img.isEmpty()) img = nativeImage.createEmpty();
  try { tray = new Tray(img.resize({ width: 16, height: 16 })); } catch (_) { return; }
  tray.setToolTip('可露希尔桌宠');
  try { tray.setContextMenu(null); } catch (_) {}
  tray.on('right-click', () => { openBoard(); });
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
  // ── 主界面看板 ──
  ipcMain.handle('board:open', () => { openBoard(); return true; });
  ipcMain.handle('board:close', () => { if (boardWin && !boardWin.isDestroyed()) { boardWin.hide(); if (win && !win.isDestroyed() && cfg.top) win.setAlwaysOnTop(true, 'screen-saver'); } return true; });
  ipcMain.handle('board:state', () => { refreshBalance(); return { form: cfg.form, through: !!passThrough, mood: cfg.mood || 'idle', days: companionDays(), balance: balCache.v, usageSec: usageToday() }; });
  ipcMain.handle('board:act', (_e, id) => {
    const map = {
      panel: 'panel', chat: 'chat', music: 'music', up: 'scale:up', down: 'scale:down',
      control: 'control', reset: 'reset', formA: 'form:skin', formB: 'form:base', through: 'toggle:through', quit: 'quit', feedback: 'feedback',
    };
    if (typeof id === 'string' && id.startsWith('mood:')) {
      const v = id.slice(5);
      cfg.mood = v; saveCfg();
      if (win && !win.isDestroyed()) win.webContents.send('cmd', { type: 'mood', v });
      return true;
    }
    const target = map[id];
    if (target) runMenuAction(target);
    return true;
  });


  // ── 反馈 ──
  ipcMain.handle('feedback:open', () => { openFeedback(); return true; });
  ipcMain.handle('feedback:close', () => { if (fbWin && !fbWin.isDestroyed()) fbWin.hide(); return true; });
  ipcMain.handle('feedback:meta', () => ({
    version: 'v' + app.getVersion(),
    platform: process.platform + ' ' + process.arch + ' / ' + require('os').release(),
    form: cfg.form,
    time: new Date().toLocaleString('zh-CN'),
  }));
  ipcMain.handle('feedback:send', (_e, p) => {
    const { clipboard, shell } = require('electron');
    const type = (p && p.type) || '建议';
    const title = ((p && p.title) || '').trim() || '未填写标题';
    const detail = ((p && p.detail) || '').trim();
    const contact = ((p && p.contact) || '').trim();
    const meta = (p && p.meta) || {};
    const body = [
      '【类型】' + type,
      '【标题】' + title,
      '',
      detail || '（没有详细描述）',
      '',
      '—— 自动附带 ——',
      '版本 ' + (meta.version || ''),
      '系统 ' + (meta.platform || ''),
      '形态 ' + (meta.form || cfg.form || ''),
      '时间 ' + (meta.time || new Date().toLocaleString('zh-CN')),
      contact ? ('联系方式 ' + contact) : '',
    ].filter((x) => x !== '').join('\r\n');
    const subj = '[可露希尔桌宠] ' + type + ' · ' + title;
    let copied = false;
    try {
      clipboard.writeText('收件人：2589210281@qq.com\r\n主题：' + subj + '\r\n\r\n' + body);
      copied = true;
    } catch (_) {}
    return { ok: true, copied, subject: subj, mail: '2589210281@qq.com' };
  });
  ipcMain.handle('feedback:openmail', () => {
    const { shell } = require('electron');
    try { shell.openExternal('https://mail.qq.com/'); } catch (_) {}
    return true;
  });
  // ── 唱片机 ──
  ipcMain.handle('music:open', () => { openMusic(); return true; });
  ipcMain.handle('lyric:close', () => { hideLyric(); return true; });
  ipcMain.handle('lyric:toggle', () => toggleLyric());
  ipcMain.handle('lyric:state', () => ({
    on: cfg.lyric !== false,
    active: lyricVisible,
    title: np ? np.title : '',
    artist: np ? np.artist : '',
    lines: lyricLines.length,
    status: lyricStatus,
  }));
  ipcMain.handle('control:toggle', () => { toggleControlMode(); return true; });
  ipcMain.handle('music:close', () => {
    if (musicWin && !musicWin.isDestroyed()) musicWin.close();
    return true;
  });
  ipcMain.handle('music:pick', async () => {
    const r = await dialog.showOpenDialog(musicWin && !musicWin.isDestroyed() ? musicWin : win, {
      title: '挑几张唱片',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '音频', extensions: ['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'wma'] }],
    });
    if (!r || r.canceled) return [];
    return r.filePaths.map((p) => {
      let url = '';
      try { url = require('url').pathToFileURL(p).href; } catch (_) {}
      return { name: path.basename(p).replace(/\.[^.]+$/, ''), url, file: p };
    }).filter((x) => x.url);
  });

  ipcMain.handle('cfg:get', () => ({ cfg, size: sizeCache }));

  ipcMain.handle('cfg:set', (_e, key, value) => {
    cfg[key] = value;
    saveCfg();
    if (win && !win.isDestroyed()) {
      if (key === 'top') win.setAlwaysOnTop(!!value, 'screen-saver');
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
  ipcMain.handle('panel:close', () => { if (boardWin && !boardWin.isDestroyed()) boardWin.close(); return true; });

  // ── 博士头像（对话页里代表用户的那张）──
  ipcMain.handle('avatar:current', () => avatarPath() || null);
  ipcMain.handle('avatar:reset', () => {
    const old = avatarPath();
    if (old) { try { fs.unlinkSync(old); } catch (_) {} }
    cfg.doctorAvatar = null;
    saveCfg();
    return { ok: true };
  });
  ipcMain.handle('avatar:pick', async () => {
    const r = await dialog.showOpenDialog(boardWin && !boardWin.isDestroyed() ? boardWin : win, {
      title: '选择博士头像',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }],
    });
    if (!r || r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
    const src = r.filePaths[0];
    const ext = (path.extname(src) || '.png').toLowerCase();
    const name = 'doctor-avatar-' + Date.now() + ext;
    const dst = path.join(APP_DATA, name);
    try {
      fs.copyFileSync(src, dst);
      const old = avatarPath();
      if (old && old !== dst) { try { fs.unlinkSync(old); } catch (_) {} }
      cfg.doctorAvatar = name;
      saveCfg();
      return { ok: true, path: dst };
    } catch (e) {
      return { ok: false, error: (e && e.message) || '复制失败' };
    }
  });

  // ── AI 对话 ──
  ipcMain.handle('chat:open', async () => { await openChat(); return true; });
  ipcMain.handle('chat:close', () => { if (boardWin && !boardWin.isDestroyed()) { try { boardWin.webContents.executeJavaScript('hidePage3()'); } catch (_) {} } return true; });
  ipcMain.handle('chat:min', () => { if (boardWin && !boardWin.isDestroyed()) boardWin.minimize(); return true; });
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
  // 天气播报等其它场景的通用合成口：走同一套 TTS 配置（gsv 优先，边缘语音兜底）
  ipcMain.handle('tts:synthText', async (_e, text) => {
    const say = String(text || '').trim();
    if (!say) return { ok: false };
    const t = cfg.tts || {};
    try {
      const r = await TTS.synth(say, {
        engine: t.engine, voice: t.voice, rate: t.rate, pitch: t.pitch, gsv: t.gsv,
      });
      if (!r || !r.buf) return { ok: false };
      return { ok: true, url: TTS.toDataUrl(r.buf, r.mime), engine: r.engine };
    } catch (e) {
      return { ok: false, error: (e && e.message) || '合成失败' };
    }
  });
  ipcMain.handle('weather:now', async () => {
    const t = await fetchWeather(true);
    if (t && win && !win.isDestroyed()) {
      await waitVoiceReady(20000);
      win.webContents.send('weather', t);
    }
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
    // 宽高固定取整、且只在真变化时下发，否则每帧一次 resize 会让页面反复
    // 重建画布，那一拍就闪黑一下
    const cur = win.getBounds();
    const w = Math.round(sizeCache ? sizeCache.w : cur.width);
    const h = Math.round(sizeCache ? sizeCache.h : cur.height);
    const nx = Math.round(x), ny = Math.round(y);
    if (cur.x === nx && cur.y === ny && cur.width === w && cur.height === h) return;
    win.setBounds({ x: nx, y: ny, width: w, height: h });
    cfg.pos = [nx, ny];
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
    if (win) win.setAlwaysOnTop(cfg.top, 'screen-saver');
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

  // 基建控制：选中干员后把键盘焦点给桌宠，WASD 才能收到
  ipcMain.handle('win:focus', () => {
    if (!win || win.isDestroyed()) return false;
    focusPet();
    return true;
  });

  ipcMain.handle('win:screen', () => {
    const d = screen.getPrimaryDisplay();
    return { workArea: d.workArea, scaleFactor: d.scaleFactor };
  });

  ipcMain.handle('menu', async () => { openBoard(); return true; });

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
  bwin.setAlwaysOnTop(true, 'screen-saver');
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
    b.setAlwaysOnTop(true, 'screen-saver');
    clearTimeout(bubbleHideTimer);
    return true;
  }
  b.setOpacity(0);
  b.showInactive();
  b.setAlwaysOnTop(true, 'screen-saver');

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

// ───────── AI 对话：对话页（已并入主菜单第三页） + 流式气泡 ─────────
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
  if (boardWin && !boardWin.isDestroyed()) {
    try { boardWin.webContents.send(channel, payload); } catch (_) {}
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
    // 带上当前音量：面板音量滑块要能管到 AI 朗读
    const vol = Math.max(0, Math.min(1, (Number(cfg.volume) || 70) / 100));
    chatSend('chat:speak', { url: TTS.toDataUrl(r.buf, r.mime), text: say, engine: r.engine, volume: vol });
  } catch (e) {
    chatSend('chat:speak', { error: (e && e.message) || '语音合成失败' });
  }
}

// 对话已并入主菜单第三页：打开看板并跳过去，不再单独开窗
async function openChat() {
  const w = openBoard();
  if (!w) return null;
  const go = () => { try { w.webContents.executeJavaScript('showPage3()'); } catch (_) {} };
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', () => setTimeout(go, 380));
  else setTimeout(go, 110);
  return w;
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

  if (!boardWin || boardWin.isDestroyed()) await openChat();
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
    { id: 'control', label: '控制干员（WASD）', k: 'Ctrl+Alt+G' },
    { id: 'board', label: '主界面看板…', k: 'Ctrl+Alt+B' },
    { id: 'panel', label: '控制面板…' },
    { id: 'music', label: '唱片机…' },
    { type: 'sep' },
    { id: 'reset', label: '重置位置' },
    { id: 'quit', label: '退出' },
  ];
}

function buildTrayMenuItems() {
  const vis = !!(win && !win.isDestroyed() && win.isVisible());
  return [
    { type: 'head', label: '可露希尔 · 采购中心' },
    { type: 'sep' },
    { id: 'vis', label: vis ? '收起桌宠' : '放出桌宠' },
    { id: 'chat', label: '和可露希尔说话…', k: 'Ctrl+Alt+C' },
    { id: 'board', label: '主界面看板…', k: 'Ctrl+Alt+B' },
    { id: 'panel', label: '控制面板…' },
    { id: 'music', label: '唱片机…' },
    { type: 'sep' },
    { type: 'head', label: '形态' },
    { id: 'form:skin', label: '原版立绘', checked: cfg.form === 'skin' },
    { id: 'form:base', label: '基建小人', checked: cfg.form === 'base' },
    { type: 'sep' },
    { id: 'toggle:through', label: '鼠标穿透', checked: passThrough, k: 'Ctrl+Alt+F9' },
    { id: 'control', label: '控制干员（WASD）', k: 'Ctrl+Alt+G' },
    { id: 'reset', label: '重置位置' },
    { type: 'sep' },
    { id: 'quit', label: '退出' },
  ];
}

async function openMenu(list) {
  const items = (Array.isArray(list) && list.length) ? list : buildMenuItems();
  menuAnchor = screen.getCursorScreenPoint();
  if (!menuWin || menuWin.isDestroyed()) {
    menuWin = new BrowserWindow({
      width: 200, height: 320, show: false,
      frame: false, transparent: true, backgroundColor: '#00000000',
      resizable: false, hasShadow: false, skipTaskbar: true,
      minimizable: false, maximizable: false, fullscreenable: false,
      webPreferences: {
        preload: path.join(__dirname, 'menu-preload.js'),
        contextIsolation: true, nodeIntegration: false,
      },
    });
    menuWin.on('blur', () => { if (menuWin && !menuWin.isDestroyed()) menuWin.hide(); });
    menuWin.on('closed', () => { menuWin = null; });
    await new Promise((r) => { menuWin.webContents.once('did-finish-load', r); menuWin.loadFile('menu.html'); });
  }
  let sz = { w: 200, h: 320 };
  try {
    sz = await menuWin.webContents.executeJavaScript(`window.initMenu(${JSON.stringify(items)})`);
  } catch (_) {}
  positionMenu(sz.w, sz.h);
  menuWin.showInactive();
  menuWin.focus();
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
      win.setAlwaysOnTop(!!cfg.top, 'screen-saver');
      saveCfg();
    }
    return;
  }
  if (kind === 'chat') { openChat(); return; }
  if (kind === 'board') { openBoard(); return; }
  if (kind === 'feedback') { openFeedback(); return; }
  if (kind === 'panel') {
    const w = openBoard();
    if (w && w.webContents) {
      const go = () => { try { w.webContents.executeJavaScript('showPage2()'); } catch (_) {} };
      if (w.webContents.isLoading()) w.webContents.once('did-finish-load', () => setTimeout(go, 400));
      else setTimeout(go, 300);
    }
    return;
  }
  if (kind === 'music') { openMusic(); return; }
  if (kind === 'control') { toggleControlMode(); return; }
  if (kind === 'vis') { if (win.isVisible()) win.hide(); else win.show(); return; }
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

// ───────── 陪伴天数 / 使用时长 / 余额 ─────────
const DAY_MS = 86400000;
function pad2(n) { return String(n).padStart(2, '0'); }
function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function companionDays() {
  let t = 0;
  if (cfg.firstRun) t = new Date(cfg.firstRun).getTime() || 0;
  if (!t) {
    try { const st = fs.statSync(CFG_PATH); t = st.birthtimeMs || st.ctimeMs || 0; } catch (_) {}
  }
  if (!t) t = Date.now();
  if (!cfg.firstRun) { cfg.firstRun = new Date(t).toISOString(); saveCfg(); }
  return Math.max(1, Math.floor((Date.now() - t) / DAY_MS) + 1);
}

let useAt = Date.now();
let useSaveAt = 0;
function usageToday() {
  const k = todayKey();
  if (!cfg.usage || cfg.usage.date !== k) cfg.usage = { date: k, sec: 0 };
  return Math.max(0, Math.round(cfg.usage.sec + (Date.now() - useAt) / 1000));
}
function usageTick() {
  const k = todayKey();
  if (!cfg.usage || cfg.usage.date !== k) cfg.usage = { date: k, sec: 0 };
  cfg.usage.sec += 5;
  useAt = Date.now();
  if (Date.now() - useSaveAt > 60000) { useSaveAt = Date.now(); saveCfg(); }
}

const https = require('https');
let balCache = { v: null, at: 0, busy: false };
function refreshBalance() {
  const now = Date.now();
  if (balCache.busy || now - balCache.at < 300000) return;
  balCache.at = now;
  balCache.busy = true;
  const done = () => { balCache.busy = false; };
  try {
    const c = effectiveAiCfg();
    const list = c.profiles || [];
    const p = list.find((x) => x.id === c.activeProfile) || list[0];
    if (!p || !p.apiKey) { balCache.v = null; return done(); }
    const u = new URL(p.baseUrl || 'https://api.deepseek.com');
    if (!/deepseek\.com$/i.test(u.hostname)) { balCache.v = null; return done(); }
    const req = https.request({
      hostname: u.hostname,
      path: '/user/balance',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + p.apiKey, Accept: 'application/json' },
      timeout: 8000,
    }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { buf += d; });
      res.on('end', () => {
        try {
          const j = JSON.parse(buf);
          const inf = (j.balance_infos || []).find((x) => x.currency === 'CNY') || (j.balance_infos || [])[0];
          balCache.v = inf ? Number(inf.total_balance) : null;
        } catch (_) { balCache.v = null; }
        done();
      });
    });
    req.on('error', () => { balCache.v = null; done(); });
    req.on('timeout', () => { try { req.destroy(); } catch (_) {} balCache.v = null; done(); });
    req.end();
  } catch (_) { balCache.v = null; done(); }
}

// ───────── 反馈窗 ─────────
let fbWin = null;
function openFeedback() {
  if (fbWin && !fbWin.isDestroyed()) { fbWin.show(); fbWin.focus(); return fbWin; }
  fbWin = new BrowserWindow({
    width: 520, height: 590, show: false, frame: false, transparent: false, center: true,
    backgroundColor: '#05080c', resizable: false, maximizable: false, fullscreenable: false,
    title: '可露希尔 · 反馈',
    webPreferences: {
      preload: path.join(__dirname, 'feedback-preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  fbWin.setMenuBarVisibility(false);
  fbWin.loadFile('feedback.html');
  fbWin.once('ready-to-show', () => fbWin.show());
  fbWin.setAlwaysOnTop(true, 'screen-saver');
  fbWin.on('closed', () => { fbWin = null; });
  return fbWin;
}

// ───────── 主界面看板 ─────────
let boardWin = null;
let boardBooted = false;
function openBoard() {
  if (boardWin && !boardWin.isDestroyed()) { boardWin.show(); boardWin.focus(); return boardWin; }
  const wk = screen.getPrimaryDisplay().workArea;
  const k = Math.min(0.88, (wk.width - 90) / 1280, (wk.height - 90) / 720);
  const W = Math.round(1280 * k), H = Math.round(720 * k);
  boardWin = new BrowserWindow({
    width: W, height: H, show: false, frame: false, transparent: false,
    backgroundColor: '#05080c', resizable: false, hasShadow: true,
    minimizable: true, maximizable: false, fullscreenable: false,
    title: '可露希尔 · 主界面', skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'board-preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  boardWin.setMenuBarVisibility(false);
  if (process.env.PNOBOOT || boardBooted) {
    boardWin.loadFile('board.html', { query: { noboot: '1' } });
  } else {
    boardBooted = true;
    boardWin.loadFile('board.html');
  }
  boardWin.webContents.once('did-finish-load', () => {
    try { boardWin.webContents.setZoomFactor(k); } catch (_) {}
  });
  boardWin.once('ready-to-show', () => boardWin.show());
  boardWin.setAlwaysOnTop(true, 'screen-saver');
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(false, 'normal');
  boardWin.on('closed', () => {
    boardWin = null;
    if (win && !win.isDestroyed() && cfg.top) win.setAlwaysOnTop(true, 'screen-saver');
  });
  return boardWin;
}

// ───────── 唱片机 ─────────
let musicWin = null;

function openMusic() {
  if (musicWin && !musicWin.isDestroyed()) {
    musicWin.show();
    musicWin.focus();
    return musicWin;
  }
  musicWin = new BrowserWindow({
    width: 452, height: 300,
    show: false, frame: false, transparent: true,
    backgroundColor: '#00000000', resizable: false, maximizable: false, minimizable: true,
    title: '可露希尔 · 唱片机', skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'music-preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  musicWin.setMenuBarVisibility(false);
  musicWin.setAlwaysOnTop(true, 'screen-saver');
  musicWin.loadFile('music.html');
  musicWin.once('ready-to-show', () => musicWin.show());
  musicWin.on('closed', () => { musicWin = null; });
  return musicWin;
}

// ───────── 桌面歌词：跟随系统正在播放的音乐 ─────────
const LYRIC = require('./lib/lyric');

let lyricWin = null;
let lyricVisible = false;
let smtcProc = null;
let smtcBuf = '';
let np = null;
let npKey = '';
let lyricLines = [];
let lyricStatus = 'wait';
const lyricTL = new LYRIC.Timeline();
let lyricHideTimer = null;
let lyricResolving = false;
let lastPushAt = 0;
let lyricFollowTimer = null;

const MUSIC_RE = /cloudmusic|netease|qqmusic|kugou|kuwo|spotify|foobar|musicbee|aimp|groove|apple.?music|tidal|deezer|soundcloud/i;
const lyricOn = () => cfg.lyric !== false;
const isMusicApp = (a) => MUSIC_RE.test(String(a || ''));

function startSmtc() {
  if (smtcProc || !lyricOn()) return;
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const sc = path.join(__dirname, 'scripts', 'smtc_loop.ps1');
  try {
    if (!fs.existsSync(sc)) return;
  } catch (_) { return; }
  try {
    smtcProc = spawn(exe, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', sc], { windowsHide: true });
    smtcBuf = '';
    smtcProc.stdout.setEncoding('utf8');
    smtcProc.stdout.on('data', (d) => {
      smtcBuf += d;
      let i;
      while ((i = smtcBuf.indexOf('\n')) >= 0) {
        const line = smtcBuf.slice(0, i).trim();
        smtcBuf = smtcBuf.slice(i + 1);
        if (line) onSmtc(line);
      }
    });
    smtcProc.on('exit', () => {
      smtcProc = null;
      setTimeout(() => { if (lyricOn()) startSmtc(); }, 6000);
    });
    smtcProc.on('error', () => { smtcProc = null; });
  } catch (_) { smtcProc = null; }
}

function stopSmtc() {
  if (smtcProc) {
    try { smtcProc.kill(); } catch (_) {}
    smtcProc = null;
  }
}

function onSmtc(line) {
  if (process.env.PLYRIC) return;
  let d = null;
  try { d = JSON.parse(line); } catch (_) { return; }
  if (!lyricOn()) { lyricIdle(); return; }

  // 系统里可能同时有多个会话（比如网易云 + B站），只认音乐类
  let pick = null;
  if (d && Array.isArray(d.s)) {
    const music = d.s.filter((x) => x && x.title && isMusicApp(x.app));
    if (music.length) {
      pick = music.find((x) => x.status === 'Playing') || music[0];
    }
  }
  if (!pick) { np = null; lyricIdle(); return; }

  np = pick;
  const key = pick.title + '\u0001' + (pick.artist || '');
  const playing = pick.status === 'Playing';
  if (key !== npKey) {
    npKey = key;
    lyricLines = [];
    lyricStatus = 'wait';
    lyricTL.start(key, pick.end || 0);
    resolveLyric(pick);
  } else {
    lyricTL.setPlaying(playing);
    if (pick.end) lyricTL.dur = pick.end;
    lyricTL.calibrate(pick.pos);
  }
  if (lyricHideTimer) { clearTimeout(lyricHideTimer); lyricHideTimer = null; }
  showLyric();
  pushLyricState();
}

function lyricIdle() {
  if (!lyricVisible || lyricHideTimer) return;
  lyricHideTimer = setTimeout(() => {
    lyricHideTimer = null;
    hideLyric();
    np = null;
    npKey = '';
    lyricLines = [];
    lyricTL.reset();
  }, 2400);
}

async function resolveLyric(d) {
  if (lyricResolving) return;
  lyricResolving = true;
  const want = d.title + '\u0001' + (d.artist || '');
  try {
    const r = await LYRIC.resolve(d.title, d.artist, (d.end || 0) * 1000);
    if (npKey !== want) return;
    lyricLines = (r && r.lines) || [];
    lyricStatus = lyricLines.length ? 'ok' : 'nolyric';
    pushLyricState(true);
  } catch (_) {
    if (npKey === want) { lyricStatus = 'nolyric'; pushLyricState(true); }
  } finally {
    lyricResolving = false;
  }
}

function placeLyric() {
  if (!lyricWin || lyricWin.isDestroyed()) return;
  const W = 620;
  const H = 132;
  let b = null;
  if (win && !win.isDestroyed()) {
    const bb = win.getBounds();
    if (sizeCache && bb.width === sizeCache.w && bb.height === sizeCache.h) b = bb;
    else if (Array.isArray(cfg.pos) && sizeCache) b = { x: cfg.pos[0], y: cfg.pos[1], width: sizeCache.w, height: sizeCache.h };
    else b = bb;
  }
  const disp = screen.getDisplayNearestPoint(b ? { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } : { x: 0, y: 0 });
  const wa = disp.workArea;
  let x;
  let y;
  if (b) {
    x = Math.round(b.x + b.width / 2 - W / 2);
    y = b.y - H - 11;
    if (y < wa.y + 4) y = Math.min(b.y + b.height + 11, wa.y + wa.height - H - 4);
  } else {
    x = Math.round(wa.x + (wa.width - W) / 2);
    y = wa.y + wa.height - H - 48;
  }
  x = Math.max(wa.x + 4, Math.min(x, wa.x + wa.width - W - 4));
  y = Math.max(wa.y + 4, Math.min(y, wa.y + wa.height - H - 4));
  const cur = lyricWin.getBounds();
  if (cur.x === x && cur.y === y && cur.width === W && cur.height === H) return;
  lyricWin.setBounds({ x, y, width: W, height: H });
}

function showLyric() {
  if (!lyricOn()) return;
  if (!lyricWin || lyricWin.isDestroyed()) { openLyric(); return; }
  placeLyric();
  if (!lyricVisible) {
    lyricWin.showInactive();
    lyricVisible = true;
    if (!lyricFollowTimer) lyricFollowTimer = setInterval(() => { if (lyricVisible) placeLyric(); }, 320);
  }
  if (lyricWin && !lyricWin.isDestroyed()) lyricWin.setAlwaysOnTop(true, 'screen-saver');
}

function hideLyric() {
  if (lyricWin && !lyricWin.isDestroyed()) lyricWin.hide();
  lyricVisible = false;
  if (lyricFollowTimer) { clearInterval(lyricFollowTimer); lyricFollowTimer = null; }
}

function openLyric() {
  if (lyricWin && !lyricWin.isDestroyed()) { showLyric(); return lyricWin; }
  lyricWin = new BrowserWindow({
    width: 620, height: 132,
    show: false, frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, maximizable: false, minimizable: false,
    focusable: false, skipTaskbar: true, hasShadow: false,
    title: '可露希尔 · 歌词',
    webPreferences: {
      preload: path.join(__dirname, 'lyric-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try { lyricWin.setMenuBarVisibility(false); } catch (_) {}
  lyricWin.setAlwaysOnTop(true, 'screen-saver');
  try { lyricWin.setIgnoreMouseEvents(true, { forward: true }); } catch (_) {}
  lyricWin.loadFile('lyric.html');
  lyricWin.webContents.on('did-finish-load', () => pushLyricState(true));
  lyricWin.once('ready-to-show', () => { showLyric(); });
  lyricWin.on('closed', () => { lyricWin = null; lyricVisible = false; });
  return lyricWin;
}

function pushLyricState(force) {
  if (!lyricWin || lyricWin.isDestroyed()) return;
  const now = Date.now();
  if (!force && now - lastPushAt < 350) return;
  lastPushAt = now;
  try {
    lyricWin.webContents.send('lyric:state', {
      title: np ? np.title : '',
      artist: np ? np.artist : '',
      lines: lyricLines,
      dur: lyricTL.dur,
      playing: lyricTL.playing,
      status: lyricStatus,
      anchor: {
        startAt: lyricTL.startAt,
        offset: lyricTL.offset,
        playing: lyricTL.playing,
        pausedAt: lyricTL.pausedAt,
      },
    });
  } catch (_) {}
}

function toggleLyric() {
  cfg.lyric = !(cfg.lyric !== false);
  saveCfg();
  if (cfg.lyric) {
    startSmtc();
    if (np) showLyric();
  } else {
    hideLyric();
    stopSmtc();
  }
  return cfg.lyric;
}

// ───────── 控制面板（已并入主菜单第二页，不再单独开窗）─────────
function openPanel() {
  return openBoard();
}

// ───────── 博士头像 ─────────
function avatarPath() {
  const f = cfg.doctorAvatar;
  if (!f) return null;
  const p = path.join(APP_DATA, f);
  try { return fs.existsSync(p) ? p : null; } catch (_) { return null; }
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
  plateWin.setAlwaysOnTop(true, 'screen-saver');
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
  let top = pet.y + pet.height + 6;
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

// 等本地语音服务就绪：首次启动模型要加载二三十秒，天气播报宁愿晚一点也别串成系统女声
async function waitVoiceReady(maxMs) {
  const t = cfg.tts || {};
  if (t.engine !== 'gsv' || !t.enabled) return;
  const g = t.gsv || {};
  const deadline = Date.now() + (maxMs || 20000);
  let h = await TTS.GSV.health(g);
  while (h && h.ok && !h.ready && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    h = await TTS.GSV.health(g);
  }
}

// 启动后 6 秒试着播一次天气
function scheduleWeather() {
  setTimeout(async () => {
    const t = await fetchWeather(false);
    if (t) lastWeatherText = t;
    if (t && win && !win.isDestroyed()) {
      await waitVoiceReady(25000);
      if (win && !win.isDestroyed()) win.webContents.send('weather', t);
    }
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