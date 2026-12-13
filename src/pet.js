// Pet：窗口内渲染 + 形态 / 缩放 / 拖动 / 漫游（对齐原版 main.py 的 Pet 类）

const BASE_DIM = { skin: [888, 748], base: [430, 505] };

const BASE_MOOD_CLIP = { idle: 'idle', sad: 'sad_idle', think: 'think_idle' };

const TRANSITIONS = {
  'idle>sad': [['sad_begin', true], ['sad_idle', false]],
  'idle>think': [['think_begin', true], ['think_idle', false]],
  'sad>idle': [['sad_exit', true], ['idle', false]],
  'think>idle': [['think_exit', true], ['idle', false]],
  'sad>think': [['sad_exit', true], ['think_begin', true], ['think_idle', false]],
  'think>sad': [['think_exit', true], ['sad_begin', true], ['sad_idle', false]],
};

const FORM_MAP = {
  idle: 'base_idle', talk: 'base_idle', happy: 'base_idle',
  celebrate: 'base_tap', interact_1: 'base_tap', interact_2: 'base_tap',
  sad_begin: 'base_idle', sad_idle: 'base_idle', sad_exit: 'base_idle',
  think_begin: 'base_idle', think_idle: 'base_idle', think_exit: 'base_idle',
};

const ANIM_RATE = [0.62, 0.8, 1.0];
const BASE_IDLE_RATE = 0.59;

// 各动作素材里"脚底"在画面高度上的位置（底下那截是透明边）
const FOOT_BOTTOM = { base_walk: 0.7782, base_idle: 0.7782, base_sit: 0.9901, base_sleep: 0.8337 };
// 脚底在画面宽度上的中心（影子要对准脚）
const FOOT_CX = { base_walk: 0.5666, base_idle: 0.5574, base_sit: 0.6431, base_sleep: 0.5566 };

// 位移靠"一个循环走多远"，摆动快慢靠"一个循环花多久"
const ROAM_LEVELS = [['慢', 0.85], ['正常', 1.0], ['快', 1.15]];
const STRIDE_RATIO = 0.269;
const WALK_CYCLE_FRAMES = 80;
const WALK_CYCLE_SECONDS = 80 / 60;
const WALK_RAMP_SECONDS = 0.12;

const IDLE_ACTIONS = [['happy', 'credited'], ['celebrate', 'credited'], ['interact_1', 'interact'], ['interact_2', 'interact']];
// 摆动档位：频率倍率、跟随插值速度
const SWAY_SPEED = { 0: [0.55, 0.11], 1: [1.0, 0.18], 2: [1.6, 0.30] };

let cfg = null;
let dpr = window.devicePixelRatio || 1;
let screenRect = { left: 0, top: 0, right: 1920, bottom: 1040 };

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d', { alpha: true });
const hud = document.getElementById('hud');
const toastEl = document.getElementById('toast');

const player = new ClipPlayer();

let form = 'base';
let mood = 'idle';
let curBitmap = null;
let curClipName = 'base_idle';

// 窗口几何（逻辑像素）
let bw = 0, bh = 0, pad = 0, winW = 0, winH = 0;
let posX = 0, posY = 0;

// 拖拽
let dragging = false, dragStart = null, movedPixels = 0, dragBase = [0, 0];

// 摆动 / 视线
let swayA = 0, swayX = 0, swayY = 0;
let energy = 0, phase = 0;
let cursor = { x: 0, y: 0 };

// 淡入淡出（形态切换）
let fadeAlpha = 1;

// 漫游状态机
const roam = {
  state: 'idle', until: 0, dir: 1, fx: null, v: 0, stuck: 0, last: 0, pause: 0, fallV: 0,
};

let rafCount = 0, lastHud = performance.now(), measuredFps = 0;

// ───────── 几何 ─────────
function bodySize() {
  const s = Number(cfg.scale) || 0.4;
  const [w, h] = BASE_DIM[form] || BASE_DIM.skin;
  return { w: Math.max(90, Math.round(w * s)), h: Math.max(80, Math.round(h * s)) };
}

function padOf() {
  const b = bodySize();
  return form === 'base' ? Math.max(6, Math.round(b.h * 0.05)) : Math.max(10, Math.round(b.h * 0.085));
}

function footGapOf(clip) {
  const b = bodySize();
  const p = padOf();
  if (form !== 'base') return p;
  const r = FOOT_BOTTOM[clip] ?? 0.7782;
  return p + Math.round(b.h * (1 - r));
}

// ───────── 尺寸 / 画布 ─────────
function applySize() {
  const b = bodySize();
  bw = b.w; bh = b.h; pad = padOf();
  winW = bw + pad * 2; winH = bh + pad * 2;
  dpr = window.devicePixelRatio || 1;
  canvas.style.width = winW + 'px';
  canvas.style.height = winH + 'px';
  // 只有尺寸真变了才改 canvas.width/height：赋值会整个清空画布，
  // 而窗口每帧 setBounds 抖动 1px 就会触发一次 resize，清空那一拍就闪一下黑
  const cw = Math.max(1, Math.round(winW * dpr));
  const ch = Math.max(1, Math.round(winH * dpr));
  if (canvas.width !== cw) canvas.width = cw;
  if (canvas.height !== ch) canvas.height = ch;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
}

// ───────── 绘制 ─────────
function paintShadow() {
  const ratio = FOOT_BOTTOM[curClipName] ?? 0.7782;
  const cxr = FOOT_CX[curClipName] ?? 0.56;
  const gap = bh * (1 - ratio);
  const cx = (pad + bw * cxr) * dpr;
  const fy = (pad + bh - gap) * dpr;
  const rx = bw * 0.30 * dpr;
  const ry = Math.max(2.5, bh * 0.024) * dpr;
  const g = ctx.createRadialGradient(cx, fy, 0, cx, fy, rx);
  g.addColorStop(0, 'rgba(0,0,0,0.38)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.20)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.translate(cx, fy);
  ctx.scale(1, ry / rx);
  ctx.translate(-cx, -fy);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, fy, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function isFlip() {
  const base = !!cfg.mirror;
  if (form === 'base' && roam.state === 'walk' && cfg.walkTurn !== false) {
    // 素材默认朝右，往左走才需要镜像
    return base !== (roam.dir < 0);
  }
  return base;
}

function render() {
  if (!curBitmap) return;
  // 纹理被提前释放时会画成黑块，这里直接跳过并计数
  if (!curBitmap.width) {
    badBitmap++;
    if (badBitmap < 6) console.log('BAD_BMP', player.current, curClipName);
    return;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.globalAlpha = fadeAlpha;
  if (form === 'base') paintShadow();

  ctx.save();
  ctx.translate((pad + bw / 2 + swayX) * dpr, (pad + bh + swayY) * dpr);
  if (Math.abs(swayA) > 0.02) ctx.rotate(swayA * Math.PI / 180);
  if (isFlip()) ctx.scale(-1, 1);
  ctx.translate(-bw / 2 * dpr, -bh * dpr);
  ctx.drawImage(curBitmap, 0, 0, bw * dpr, bh * dpr);
  ctx.restore();
  ctx.globalAlpha = 1;
}

let badBitmap = 0;
window.__badBitmap = () => badBitmap;

// 监视野：脸部区域亮度，低于中位数三成说明脸被压黑了
const faceWatch = { vals: [], alerts: 0 };
setInterval(() => {
  if (!canvas || !bw) return;
  try {
    const s = Math.max(8, Math.round(34 * dpr));
    const x = Math.round((pad + bw * 0.30) * dpr);
    const y = Math.round((pad + bh * 0.26) * dpr);
    if (x + s > canvas.width || y + s > canvas.height) return;
    const d = ctx.getImageData(x, y, s, s).data;
    let sum = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 180) { sum += (d[i] + d[i + 1] + d[i + 2]) / 3; n++; }
    }
    if (n < s * s * 0.2) return;
    const v = sum / n;
    faceWatch.vals.push(v);
    if (faceWatch.vals.length > 25) faceWatch.vals.shift();
    if (faceWatch.vals.length === 25) {
      const sorted = [...faceWatch.vals].sort((a, b) => a - b);
      const med = sorted[12];
      if (med > 40 && v < med * 0.72) {
        faceWatch.alerts++;
        if (faceWatch.alerts < 10) {
          console.log('FACE_DARK', v.toFixed(1), 'med', med.toFixed(1), curClipName, player.current);
        }
      }
    }
  } catch (_) {}
}, 200);
window.__faceAlerts = () => faceWatch.alerts;

// 已画过的旧帧延后释放：留两帧缓冲，避免还没上屏就被 close
let pendingClose = [];
player.onFrame = (bmp) => {
  if (curBitmap && curBitmap !== bmp) pendingClose.push(curBitmap);
  curBitmap = bmp;
};

// ───────── 形态 / 动作 ─────────
function mapClip(clip) {
  if (form !== 'base' || clip.startsWith('base_')) return clip;
  return FORM_MAP[clip] || 'base_idle';
}

function walkMult() {
  const i = Math.max(0, Math.min(ROAM_LEVELS.length - 1, Number(cfg.roamSpeed) || 0));
  return ROAM_LEVELS[i][1];
}

function walkSpeed() {
  return bh * STRIDE_RATIO * walkMult() / WALK_CYCLE_SECONDS;
}

function walkRate() {
  // 素材原生 60fps、一个循环 80 帧；播放器按 120fps 出帧，故再除 120
  return (WALK_CYCLE_FRAMES / WALK_CYCLE_SECONDS / 120) * walkMult();
}

function applyRate() {
  if (form === 'base') {
    if (roam.state === 'walk') player.setRate(walkRate());
    else player.setRate(BASE_IDLE_RATE);
  } else {
    const idx = Math.max(0, Math.min(ANIM_RATE.length - 1, Number(cfg.animRate ?? 1)));
    player.setRate(ANIM_RATE[idx]);
  }
}

function loopClip(clip) {
  const c = mapClip(clip);
  curClipName = c;
  applyRate();
  player.playLoop(c);
}

function setMood(next) {
  if (next === mood) return;
  const steps = TRANSITIONS[`${mood}>${next}`];
  mood = next;
  if (!steps) { loopClip(BASE_MOOD_CLIP[next] || 'idle'); return; }
  applyRate();
  player.playSequence(steps.map(([c, once]) => ({ clip: mapClip(c), once })),
    () => { if (mood === next) loopClip(BASE_MOOD_CLIP[next] || 'idle'); });
}

function setForm(next) {
  if (next === form) return;
  exitControl();
  // 先淡出到透明，换素材，再淡入（120ms）
  fadeAlpha = 0;
  setTimeout(async () => {
    form = next;
    mood = 'idle';
    roam.state = 'idle';
    roam.fx = null;
    applySize();
    const p = await window.pet.pos();
    if (p) { posX = p[0]; posY = p[1]; }
    applyRate();
    loopClip(next === 'base' ? 'base_idle' : 'idle');
    setTimeout(() => { fadeAlpha = 1; }, 60);
  }, 130);
}

// ───────── 窗口位置 ─────────
function setPos(x, y) {
  const nx = Math.round(x), ny = Math.round(y);
  if (nx === posX && ny === posY) return;
  posX = nx; posY = ny;
  window.pet.move(nx, ny);
}

// ───────── 漫游 ─────────
let anchorInfo = { active: false };

function groundLine() {
  if (anchorInfo.active && form === 'base' && Number.isFinite(anchorInfo.ground)) {
    return anchorInfo.ground;
  }
  const g = screenRect.bottom - winH + footGapOf(curClipName) - 2;
  return Number.isFinite(g) ? g : 0;
}

function pickAction(now) {
  const r = Math.random();
  if (r < 0.55) {
    roam.state = 'walk';
    roam.until = now + (1.6 + Math.random() * 3.6) * 1000;
    roam.fx = posX;
    roam.stuck = 0;
    roam.v = 0;
    roam.lastShown = player.shown;
    if (Math.random() < 0.5) roam.dir *= -1;
    curClipName = 'base_walk';
    applyRate();
    player.playLoop('base_walk');
  } else if (r < 0.68) {
    roam.state = 'sit';
    roam.until = now + (2.5 + Math.random() * 2.5) * 1000;
    curClipName = 'base_sit';
    applyRate();
    player.playLoop('base_sit');
  } else if (r < 0.76) {
    roam.state = 'sleep';
    roam.until = now + (3.0 + Math.random() * 3.0) * 1000;
    curClipName = 'base_sleep';
    applyRate();
    player.playLoop('base_sleep');
  } else {
    startIdle(now, 1500 + Math.random() * 2500);
  }
}

function startIdle(now, span = 1800) {
  roam.state = 'idle';
  roam.until = now + span;
  roam.fx = null;
  roam.stuck = 0;
  roam.v = 0;
  if (form === 'base') {
    curClipName = 'base_idle';
    applyRate();
    player.playLoop('base_idle');
  }
}

function tickRoam(now) {
  const dt = Math.min(0.05, (now - roam.last) / 1000);
  roam.last = now;
  if (control.on) return;
  if (dragging || form !== 'base') return;
  if (!cfg.roam || cfg.through) return;
  if (now < roam.pause) return;
  if (player.busy) return;

  // 落地（重力）
  const ground = groundLine();
  if (posY < ground) {
    roam.fallV += 1500 * dt;
    const y = Math.min(ground, posY + roam.fallV * dt);
    setPos(posX, y);
    if (Math.round(y) >= ground) roam.fallV = 0;
  } else {
    roam.fallV = 0;
  }

  const lo = anchorInfo.active ? anchorInfo.lo : screenRect.left - 10;
  const hi = anchorInfo.active ? anchorInfo.hi : screenRect.right - winW + 10;

  if (roam.state === 'walk') {
    // 位移跟着画面帧走：这一拍真正换了几帧，就走几帧的距离。
    // 解码偶尔供不上时画面停住、位移也停住，不会再出现"人不动腿在滑"的平移感。
    const shownNow = player.shown;
    const frames = Math.max(0, shownNow - (roam.lastShown ?? shownNow));
    roam.lastShown = shownNow;
    const sec = frames / Math.max(1, player.fps * (player.rate || 1));

    const spd = walkSpeed();
    // 起步/收步缓动：速度指数逼近，不会一瞬从 0 跳到满速
    const k = WALK_RAMP_SECONDS <= 0 ? 1 : Math.min(1, dt / WALK_RAMP_SECONDS);
    roam.v += (spd - roam.v) * k;

    if (frames === 0) {
      // 缓存没接上：原地等它，别把这当成卡住去换动作
      if (now >= roam.until) startIdle(now);
      return;
    }

    if (roam.fx === null) roam.fx = posX;
    roam.fx += roam.dir * roam.v * sec;
    if (roam.fx <= lo || roam.fx >= hi) {
      roam.fx = Math.min(Math.max(roam.fx, lo), hi);
      roam.dir *= -1;
    }
    const nx = Math.round(roam.fx);
    if (nx === posX) {
      // 位移不足一个像素（速度慢 / 被边界卡住）时不要原地踏步
      roam.stuck += dt;
      if (roam.stuck > 0.35) {
        roam.stuck = 0;
        roam.fx = null;
        if (hi - lo < 4) startIdle(now);
        else if (!(lo + 2 < posX && posX < hi - 2)) startIdle(now);
        else roam.dir *= -1;
      }
    } else {
      roam.stuck = 0;
      setPos(nx, posY);
    }
    if (now >= roam.until) startIdle(now);
  } else if (now >= roam.until) {
    pickAction(now);
  }
}

// ───────── 视线跟随 / 摆动 ─────────
function tickMotion(dt) {
  const [boost, lerp] = SWAY_SPEED[Number(cfg.swaySpeed) || 0] || SWAY_SPEED[0];
  let tA = 0, tX = 0, tY = 0;
  if (cfg.follow) {
    const gx = posX + winW / 2;
    const gy = posY + winH * 0.55;
    let dx = (cursor.x - gx) / Math.max(180, winW * 1.4);
    let dy = (cursor.y - gy) / Math.max(180, winH * 1.4);
    dx = Math.max(-1, Math.min(1, dx));
    dy = Math.max(-1, Math.min(1, dy));
    tX = dx * 9;
    tY = dy * 5;
    tA = Math.max(-2.4, Math.min(2.4, dx * 2.4));
  }
  energy *= 0.85;
  phase += 0.05 * boost;
  void dt;

  const f = Math.min(1, lerp * (dt * 60));
  swayA += (tA - swayA) * f;
  swayX += (tX - swayX) * f;
  swayY += (tY - swayY) * f;
}

// ───────── 主循环 ─────────
// 动态帧率：站着不动 30fps 省电，走路 / 动作 / 拖拽才拉满
let paused = false;
let rafId = 0;
let ecoMode = false;

function capFps() {
  return Math.max(30, Number(cfg && cfg.fps) || 120);
}

function wantFps() {
  const cap = capFps();
  if (dragging) return cap;
  if (control.on) return cap;
  if (player.busy) return cap;
  if (roam.state === 'walk' || roam.state === 'fall') return cap;
  if (fadeAlpha < 1) return cap;
  return 30;
}

function startLoop() {
  if (rafId || paused) return;
  loop._t = performance.now();
  loop._r = 0;
  rafId = requestAnimationFrame(loop);
}

function stopLoop() {
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
}

function loop(now) {
  rafId = 0;
  if (paused) return;
  const want = wantFps();
  ecoMode = want < capFps();
  player.cacheSize = ecoMode ? 10 : 24;
  if (now - (loop._r || 0) < 1000 / want - 0.8) {
    rafId = requestAnimationFrame(loop);
    return;
  }
  const dt = Math.min(0.08, (now - (loop._t || now)) / 1000) || 0.016;
  loop._t = now;
  loop._r = now;
  player.tick(now);
  tickRoam(now);
  tickControl(dt);
  tickMotion(dt);
  render();
  // 释放已上屏的旧帧，多留几帧缓冲：只留 2 帧时，GPU 合成稍有积压就会
  // 在那一拍画到已 close 的位图上，表现为"摆动时闪一下就黑"
  while (pendingClose.length > 6) {
    const old = pendingClose.shift();
    try { old.close(); } catch (_) {}
  }
  rafCount++;
  if (now - lastHud > 1000) {
    measuredFps = rafCount * 1000 / (now - lastHud);
    rafCount = 0;
    lastHud = now;
    // 面板状态栏用：形态 / 实际帧率 / 音乐采集是否可用
    window.pet.reportState({ fps: Math.round(measuredFps), form, eco: ecoMode });
    if (hud.style.display !== 'none') {
      hud.textContent =
        `${curClipName}\n${player.current}/${player.frames}\n${measuredFps.toFixed(0)} fps${ecoMode ? ' eco' : ''}\n`
        + `rate ${player.rate.toFixed(2)}\n${roam.state} ${Math.round(posX)},${Math.round(posY)}`;
    }
  }
  rafId = requestAnimationFrame(loop);
}

// ───────── 拖动 / 点击 ─────────
canvas.addEventListener('mousedown', async (e) => {
  if (e.button !== 0) return;
  dragging = true;
  movedPixels = 0;
  dragStart = { sx: e.screenX, sy: e.screenY };
  window.pet.unanchor();
  const p = await window.pet.pos();
  if (p) { dragBase = [p[0], p[1]]; posX = p[0]; posY = p[1]; }
});

window.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  const dx = e.screenX - dragStart.sx;
  const dy = e.screenY - dragStart.sy;
  movedPixels = Math.max(movedPixels, Math.abs(dx) + Math.abs(dy));
  posX = dragBase[0] + dx;
  posY = dragBase[1] + dy;
  window.pet.move(posX, posY);
});

let pendingClick = null;

window.addEventListener('mouseup', () => {
  if (!dragging) return;
  dragging = false;
  if (movedPixels < 4) {
    if ((cfg.dblClickAction || 'panel') === 'chat') {
      if (pendingClick) {
        clearTimeout(pendingClick);
        pendingClick = null;
        window.pet.chatOpen();
      } else {
        pendingClick = setTimeout(() => { pendingClick = null; onPetClick(); }, 230);
      }
    } else {
      onPetClick();
    }
  } else {
    // 松手时判断落点：脚踩在窗口上沿就站上去，落在窗口里面就坐下
    window.pet.perch().then(() => window.pet.pos()).then((p) => {
      if (p) { posX = p[0]; posY = p[1]; }
      roam.fx = null;
      roam.pause = performance.now() + 500;
    });
  }
  roam.fx = null;
  roam.last = performance.now();
});

// ───────── 基建：选中干员 + WASD 控制 ─────────
const selRing = document.getElementById('selring');
const control = { on: false, keys: { w: 0, a: 0, s: 0, d: 0 }, dir: 1 };

function controlSpeed() {
  const s = Number(cfg.scale) || 0.25;
  return Math.round(140 + 440 * Math.min(1, s / 0.35));
}

function setSelected(on) {
  const want = !!on && form === 'base';
  if (want === control.on) return;
  control.on = want;
  console.log('SEL', want ? 'on' : 'off', 'form=' + form);
  if (selRing) selRing.style.display = want ? 'block' : 'none';
  if (want) {
    dragging = false;
    roam.state = 'idle';
    roam.fx = null;
    roam.v = 0;
    roam.until = Number.MAX_SAFE_INTEGER;
    roam.pause = Number.MAX_SAFE_INTEGER;
    curClipName = 'base_idle';
    applyRate();
    player.playLoop('base_idle');
    window.pet.focusWin();
    showToast('已选中 · WASD 走动，Esc 或再按 Ctrl+Alt+G 退出');
  } else {
    for (const k in control.keys) control.keys[k] = 0;
    roam.pause = 0;
    roam.last = performance.now();
    startIdle(performance.now(), 1200);
  }
}

function exitControl() { if (control.on) setSelected(false); }

function tickControl(dt) {
  if (!control.on) return;
  if (dragging || form !== 'base') { exitingControlCheck(); return; }
  const { w, a, s, d } = control.keys;
  let dx = (d ? 1 : 0) - (a ? 1 : 0);
  let dy = (s ? 1 : 0) - (w ? 1 : 0);
  const moving = (dx !== 0 || dy !== 0);
  if (moving) {
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const spd = controlSpeed();
    posX += dx * spd * dt;
    posY += dy * spd * dt;
    if (dx > 0) control.dir = 1;
    else if (dx < 0) control.dir = -1;
    roam.dir = control.dir;
    if (curClipName !== 'base_walk' && !player.busy) {
      curClipName = 'base_walk';
      applyRate();
      player.playLoop('base_walk');
    }
  } else if (curClipName !== 'base_idle' && !player.busy) {
    curClipName = 'base_idle';
    applyRate();
    player.playLoop('base_idle');
  }
  // 不出屏幕
  const lo = screenRect.left - 10;
  const hi = Math.max(lo, screenRect.right - winW + 10);
  const top = screenRect.top - 10;
  const bot = Math.max(top, screenRect.bottom - winH + footGapOf(curClipName) - 2);
  posX = Math.min(Math.max(posX, lo), hi);
  posY = Math.min(Math.max(posY, top), bot);
  setPos(posX, posY);
}

function exitingControlCheck() {
  if (form !== 'base') exitControl();
}

window.addEventListener('keydown', (e) => {
  if (!control.on) return;
  const k = (e.key || '').toLowerCase();
  if (k === 'escape' || k === 'esc') { setSelected(false); e.preventDefault(); return; }
  if (k === 'w' || k === 'a' || k === 's' || k === 'd') {
    control.keys[k] = 1;
    e.preventDefault();
  }
});

window.addEventListener('keyup', (e) => {
  const k = (e.key || '').toLowerCase();
  if (k in control.keys) control.keys[k] = 0;
});

// 焦点被抢走只清空按键，不退出选中：否则点一下别的窗口回来就"按键没反应"
window.addEventListener('blur', () => {
  for (const k in control.keys) control.keys[k] = 0;
});

function onPetClick() {
  if (form === 'skin') {
    trigger('talk', 'interact');
    return;
  }
  if (!control.on) {
    setSelected(true);
    return;
  }
    curClipName = 'base_tap';
  applyRate();
  player.playOnce('base_tap', () => { roam.state = 'idle'; loopClip('base_idle'); });
  roam.pause = performance.now() + 3200;
  const text = pickLine('interact');
  if (text) {
    const ms = speak(text);
    const dur = ms > 0 ? Math.max(4200, ms + 2000) : Math.max(4200, text.replace(/\s/g, '').length * 90);
    window.pet.bubble(text, dur);
  }
}

// ───────── 滚轮缩放（主进程底边锚定）─────────
window.addEventListener('wheel', async (e) => {
  e.preventDefault();
  const step = e.deltaY < 0 ? 0.05 : -0.05;
  const r = await window.pet.scale(step);
  if (r) {
    cfg.scale = r.scale;
    applySize();
    posX = r.x; posY = r.y;
    roam.fx = null;
    showToast(`大小 ${Math.round(cfg.scale * 100)}%`);
  }
}, { passive: false });

// ───────── 右键菜单 ─────────
window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  window.pet.menu();
});

let toastTimer = null;
function showToast(text) {
  toastEl.textContent = text;
  toastEl.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.display = 'none'; }, 1100);
}

// ───────── 台词 / 语音 ─────────
let DIALOGUES = {};
let MANIFEST = {};
const voiceAudio = new Audio();
const weatherAudio = new Audio();
const chimeAudio = new Audio('assets/res/alarm.wav');

async function loadVoiceData() {
  // file:// 下 fetch 会被拦，走主进程读文件
  const d = await window.pet.loadJson('assets/dialogues.json');
  DIALOGUES = d || {};
  const m = await window.pet.loadJson('assets/voice/manifest.json');
  MANIFEST = m || {};
}

function speak(text) {
  const info = MANIFEST[text];
  if (!info) return 0;
  const key = cfg.lang === 'ja' ? 'ja' : 'zh';
  const file = info[key] || info.zh;
  if (!file) return 0;
  try {
    voiceAudio.pause();
    voiceAudio.src = 'assets/voice/' + file;
    voiceAudio.volume = Math.max(0, Math.min(1, (Number(cfg.volume) || 70) / 100));
    voiceAudio.play().catch(() => {});
  } catch (_) {}
  return Number(key === 'ja' ? info.jaMs : info.zhMs) || 0;
}

function pickLine(poolKey) {
  const pool = DIALOGUES[poolKey] || DIALOGUES.interact || [];
  if (!pool.length) return '';
  return pool[Math.floor(Math.random() * pool.length)];
}

async function trigger(clip, poolKey, textOverride) {
  const text = textOverride || pickLine(poolKey || 'interact');
  curClipName = mapClip(clip);
  applyRate();
  player.playSequence(
    [{ clip: mapClip(clip), once: true }, { clip: mapClip(BASE_MOOD_CLIP[mood] || 'idle'), once: false }],
    () => {}
  );
  if (form === 'base') {
    roam.pause = performance.now() + 3200;
    roam.state = 'idle';
    roam.until = performance.now() + 3200;
  }
  if (!text) return;
  const ms = speak(text);
  const dur = ms > 0 ? Math.max(4200, ms + 2000) : Math.max(4200, text.replace(/\s/g, '').length * 90);
  window.pet.bubble(text, dur);
}

// ───────── 待机小动作 / 主动搭话 ─────────
let idleTimer = null;
function scheduleIdleAction() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    scheduleIdleAction();
    if (!cfg.idleActs) return;
    if (player.busy) return;
    if (mood !== 'idle') return;
    if (form === 'base' && cfg.roam) return;   // 漫游形态有自己的节奏
    if (Math.random() < 0.45) return;          // 有时只左右看看，不换动作
    const [clip, pool] = IDLE_ACTIONS[Math.floor(Math.random() * IDLE_ACTIONS.length)];
    trigger(clip, pool);
  }, 38000 + Math.random() * 34000);
}

let chatterTimer = null;
function scheduleChatter() {
  clearTimeout(chatterTimer);
  chatterTimer = setTimeout(() => {
    scheduleChatter();
    if (player.busy) return;
    const key = mood === 'sad' ? 'interactSadIdle' : mood === 'think' ? 'interactThinkIdle' : 'idle';
    trigger('talk', key);
  }, 50000 + Math.random() * 45000);
}

// ───────── 启动 ─────────
(async () => {
  const r = await window.pet.getCfg();
  cfg = r.cfg;
  form = cfg.form || 'base';
  applySize();

  const sc = await window.pet.screen();
  if (sc && sc.workArea) {
    const a = sc.workArea;
    // Electron 给的是 {x,y,width,height}，内部统一用 left/top/right/bottom
    screenRect = (typeof a.left === 'number')
      ? { left: a.left, top: a.top, right: a.right, bottom: a.bottom }
      : { left: a.x, top: a.y, right: a.x + a.width, bottom: a.y + a.height };
  }

  const p = await window.pet.pos();
  if (p) { posX = p[0]; posY = p[1]; }

  applyRate();
  loopClip(form === 'base' ? 'base_idle' : 'idle');
  roam.last = performance.now();
  startLoop();
  loadVoiceData();
  scheduleIdleAction();
  scheduleChatter();

  window.pet.onForm((f) => setForm(f));
  window.pet.onCmd((c) => {
    if (!c) return;
    if (c.type === 'mood') setMood(c.v);
    if (c.type === 'through') { cfg.through = !!c.v; }
    if (c.type === 'controlToggle') {
      if (form !== 'base') { setForm('base'); }
      setSelected(!control.on);
    }
    if (c.type === 'controlOff') setSelected(false);
  });
  window.pet.onAiState((v) => {
    if (v === 'thinking') setMood('think');
    else if (v === 'idle') setMood('idle');
  });
  window.pet.onPause((v) => {
    paused = !!v;
    if (paused) stopLoop();
    else startLoop();
  });
  document.addEventListener('visibilitychange', () => {
    paused = document.hidden;
    if (paused) stopLoop();
    else startLoop();
  });
  window.pet.onResized((ns) => {
    if (!ns) return;
    if (ns.scale) cfg.scale = ns.scale;
    applySize();
    if (typeof ns.x === 'number') { posX = ns.x; posY = ns.y; }
    roam.fx = null;
  });
  window.pet.onCursor((c) => { cursor = c; });
  window.pet.onAnchor((a) => {
    anchorInfo = a || { active: false };
    roam.fx = null;
    if (a && a.active) {
      if (typeof a.x === 'number') posX = a.x;
      if (typeof a.y === 'number') posY = a.y;
      roam.pause = performance.now() + 600;
    }
  });

  window.pet.onCfg((c) => {
    if (!c) return;
    const prevScale = cfg.scale;
    cfg = c;
    if (c.scale !== prevScale) { applySize(); roam.fx = null; }
    if (c.form && c.form !== form) exitControl();
    applyRate();
  });

  let weatherSeq = 0;
  window.pet.onWeather(async (t) => {
    if (!t) return;
    const dur = Math.max(6000, t.length * 150);
    window.pet.bubble(t, dur);
    if (!cfg.weatherSpeak) return;
    const seq = ++weatherSeq;
    // 先用可露希尔本人音色合成，模型没起来或合成失败再退回系统语音
    try {
      const r = await window.pet.ttsText(t);
      if (seq !== weatherSeq) return;
      if (r && r.ok && r.url) {
        weatherAudio.pause();
        weatherAudio.src = r.url;
        weatherAudio.volume = Math.max(0, Math.min(1, (Number(cfg.volume) || 70) / 100));
        await weatherAudio.play();
        return;
      }
    } catch (_) {}
    if (seq !== weatherSeq) return;
    try {
      const u = new SpeechSynthesisUtterance(t);
      u.lang = 'zh-CN';
      u.rate = 1.0;
      u.volume = Math.max(0, Math.min(1, (Number(cfg.volume) || 70) / 100));
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (_) {}
  });

  window.pet.onAlarm((a) => {
    if (!a) return;
    try {
      chimeAudio.currentTime = 0;
      chimeAudio.volume = Math.max(0, Math.min(1, (Number(cfg.volume) || 70) / 100));
      chimeAudio.play().catch(() => {});
    } catch (_) {}
    trigger('celebrate', null, a.text);
  });
  window.pet.onToggleThrough(() => {
    cfg.through = !cfg.through;
    window.pet.through(cfg.through);
    showToast(cfg.through ? '穿透已开' : '穿透已关');
  });
  window.pet.onThrough((v) => {
    cfg.through = v;
    showToast(v ? '穿透已开' : '穿透已关');
  });

  // 调试 HUD：Ctrl+Alt+D
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'd') {
      hud.style.display = hud.style.display === 'none' ? 'block' : 'none';
    }
  });
  if (location.search.includes('hud=1')) hud.style.display = 'block';
})();