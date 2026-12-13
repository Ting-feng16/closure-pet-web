// ClipPlayer：从原版 PySide6 的 ClipPlayer 移植
// 素材是动图 WebP，用 ImageDecoder 逐帧解码，rAF 控节拍。
// 关键：一拍只推进一帧（原版踩过"一拍掏空队列"导致 4.2 倍速的坑）。

const ANIM_BASE = 'assets/anim/';

class ClipPlayer {
  constructor() {
    this.decoder = null;
    this.total = 0;
    this.cur = 0;
    this.cache = new Map();      // index -> ImageBitmap
    this.cacheSize = 24;
    this.pumpBusy = false;
    this.pumpTimer = null;

    this.clip = null;
    this.rate = 1;
    this.fps = 120;
    this.acc = 0;
    this.last = performance.now();
    this.onceMode = false;
    this.sequence = null;
    this.seqIndex = 0;
    this.totalFrames = 0;

    this.onFrame = null;
    this.onFinish = null;
    this.onProgress = null;      // (cur, total)

    this.shown = 0;              // 已真正上屏的帧数（漫游位移按它驱动）
    this.starve = false;         // 缓存供不上、这一拍没推进

    this._bufCache = new Map();  // clip -> ArrayBuffer（LRU 保留少量）
    this._bufOrder = [];
  }

  async _fetch(clip) {
    if (this._bufCache.has(clip)) return this._bufCache.get(clip);
    const buf = await (await fetch(ANIM_BASE + clip + '.webp')).arrayBuffer();
    this._bufCache.set(clip, buf);
    this._bufOrder.push(clip);
    while (this._bufOrder.length > 3) {
      const old = this._bufOrder.shift();
      if (old !== this.clip) this._bufCache.delete(old);
    }
    return buf;
  }

  _clearCache() {
    for (const b of this.cache.values()) b.close();
    this.cache.clear();
  }

  async load(clip) {
    if (this.clip === clip) return;
    const buf = await this._fetch(clip);
    // 释放旧解码器
    this._clearCache();
    if (this.decoder) { try { this.decoder.close(); } catch (_) {} }
    this.decoder = new ImageDecoder({ data: buf, type: 'image/webp', colorSpaceConversion: 'none' });
    await this.decoder.tracks.ready;
    this.total = this.decoder.tracks.selectedTrack.frameCount;
    this.totalFrames = this.total;
    this.clip = clip;
    this.cur = 0;
    this.acc = 0;

    const first = await this.decoder.decode({ frameIndex: 0 });
    const bmp = await createImageBitmap(first.image);
    first.image.close();
    // 首帧直接交给显示层，不占缓存槽位（否则缓存永远缺一格）
    if (this.onFrame) this.onFrame(bmp);
    this._pump();
  }

  _pump() {
    if (this.pumpTimer) return;
    this.pumpTimer = setInterval(() => this._pumpOnce(), 4);
  }

  _pumpOnce() {
    if (this.pumpBusy || !this.decoder || !this.total) return;
    this.pumpBusy = true;
    (async () => {
      try {
        let guard = 0;
        while (this.cache.size < this.cacheSize && guard++ < 48) {
          let idx = -1;
          for (let i = 1; i <= this.cacheSize + 1; i++) {
            const n = (this.cur + i) % this.total;
            if (!this.cache.has(n)) { idx = n; break; }
          }
          if (idx < 0) break;
          try {
            const { image } = await this.decoder.decode({ frameIndex: idx });
            const bmp = await createImageBitmap(image);
            image.close();
            this.cache.set(idx, bmp);
          } catch (e) { break; }
        }
      } finally {
        this.pumpBusy = false;
      }
    })();
  }

  _advance() {
    if (!this.total) return;
    const nxt = (this.cur + 1) % this.total;
    const arrived = nxt === 0;

    if (this.onceMode && arrived) {
      // 单次播放结束
      if (this.sequence) {
        this.seqIndex++;
        if (this.seqIndex < this.sequence.length) {
          const step = this.sequence[this.seqIndex];
          this._startStep(step);
          return;
        }
        this.sequence = null;
        if (this.onFinish) this.onFinish();
        return;
      }
      if (this.onFinish) this.onFinish();
      return;
    }

    const f = this.cache.get(nxt);
    if (f) {
      // 取出即消费：从窗口移除，让 pump 补下一帧；bitmap 生命周期交给显示层
      this.cache.delete(nxt);
      this.cur = nxt;
      this.shown += 1;
      this.starve = false;
      if (this.onFrame) this.onFrame(f);
    } else {
      // 缓存空了：这一拍画面不动，调用方据此停住位移，别出现"人不动腿在滑"
      this.starve = true;
    }
    if (this.onProgress) this.onProgress(this.cur, this.total);
  }

  _startStep(step) {
    this.onceMode = !!step.once;
    this.load(step.clip).then(() => {
      if (this.onProgress) this.onProgress(this.cur, this.total);
    });
  }

  // 跳过 n 帧只解最后一帧：静止时不需要中间帧，省掉大半解码
  _advanceN(n) {
    if (this.onceMode || this.sequence) {
      for (let i = 0; i < n; i++) this._advance();
      return;
    }
    const target = (this.cur + n) % this.total;
    for (let i = 1; i < n; i++) {
      const idx = (this.cur + i) % this.total;
      const f = this.cache.get(idx);
      if (f) { this.cache.delete(idx); try { f.close(); } catch (_) {} }
    }
    const f = this.cache.get(target);
    if (f) {
      this.cache.delete(target);
      this.cur = target;
      this.shown += n;
      this.starve = false;
      if (this.onFrame) this.onFrame(f);
    } else {
      this.starve = true;
    }
    if (this.onProgress) this.onProgress(this.cur, this.total);
  }

  tick(now) {
    const dt = Math.min(80, now - this.last);
    this.last = now;
    if (!this.total) return;
    this.acc += dt;
    const step = 1000 / (this.fps * this.rate);
    let n = 0;
    while (this.acc >= step && n < 8) { this.acc -= step; n += 1; }
    if (!n) return;
    // 落后时不追帧：追帧会看到画面一顿再猛地跳一格，就是待机"抽风"的来源
    if (n > 1) this.acc = Math.min(this.acc, step * 0.5);
    this._advance();
  }

  setRate(r) { this.rate = Math.max(0.05, r); }

  // 单次动作 / 序列播放中：漫游要暂停，别在播放小动作时挪窗口
  get busy() { return this.onceMode || !!this.sequence; }

  playLoop(clip) {
    this.sequence = null;
    this.onceMode = false;
    this.load(clip);
  }

  playOnce(clip, onDone) {
    this.sequence = null;
    this.onceMode = true;
    this.onFinish = onDone || null;
    this.load(clip);
  }

  playSequence(steps, onDone) {
    this.sequence = steps;
    this.seqIndex = 0;
    this.onFinish = onDone || null;
    this._startStep(steps[0]);
  }

  get current() { return this.cur; }
  get frames() { return this.total; }
}