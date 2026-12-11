// 二进制差分：给大文件（exe/dll）生成小补丁
// 思路是单向 rsync —— 把新旧文件切块，相同块只记"从旧文件第几位拷多少字节"，
// 只有真正不同的块才附带原始数据。exe 改版本号只动资源段几 KB，所以效果非常明显。
const crypto = require('crypto');
const zlib = require('zlib');

const MAGIC = 'CPDIFF01';
const BLOCK = 8192;
const MIN_BLOCK = 1024;   // 尾部不足一块的碎片不进索引

function crc(buf, off, len) {
  return zlib.crc32(buf.subarray(off, off + len));
}

function equal(a, ao, b, bo, len) {
  for (let i = 0; i < len; i++) {
    if (a[ao + i] !== b[bo + i]) return false;
  }
  return true;
}

// 旧文件建索引：crc -> [偏移...]
function buildIndex(oldBuf) {
  const idx = new Map();
  for (let off = 0; off + MIN_BLOCK <= oldBuf.length; off += BLOCK) {
    const len = Math.min(BLOCK, oldBuf.length - off);
    const key = len + ':' + crc(oldBuf, off, len);
    let arr = idx.get(key);
    if (!arr) { arr = []; idx.set(key, arr); }
    arr.push(off);
  }
  return idx;
}

/**
 * oldBuf -> newBuf 的补丁
 * @returns {Buffer} 补丁体（可能比原文件还大，调用方自行决定用不用）
 */
function makeDiff(oldBuf, newBuf) {
  const idx = buildIndex(oldBuf);
  const ops = [];
  const lits = [];
  let litLen = 0;

  let i = 0;
  while (i < newBuf.length) {
    const len = Math.min(BLOCK, newBuf.length - i);
    let hit = -1;

    if (len >= MIN_BLOCK) {
      const key = len + ':' + crc(newBuf, i, len);
      const cands = idx.get(key);
      if (cands) {
        for (const off of cands) {
          if (equal(oldBuf, off, newBuf, i, len)) { hit = off; break; }
        }
      }
    }

    if (hit >= 0) {
      const last = ops[ops.length - 1];
      // 连续的内存块合并成一条 copy，减少指令数
      if (last && last.t === 0 && last.o + last.n === hit) last.n += len;
      else ops.push({ t: 0, o: hit, n: len });
      i += len;
    } else {
      lits.push(newBuf.subarray(i, i + len));
      litLen += len;
      const last = ops[ops.length - 1];
      if (last && last.t === 1) last.n += len;
      else ops.push({ t: 1, o: litLen - len, n: len });
      i += len;
    }
  }

  const litBuf = Buffer.concat(lits, litLen);
  const head = Buffer.alloc(8 + 4 + 4 + 32);
  head.write(MAGIC, 0, 'ascii');
  head.writeUInt32LE(newBuf.length, 8);
  head.writeUInt32LE(ops.length, 12);
  crypto.createHash('sha256').update(newBuf).digest().copy(head, 16);

  const opBuf = Buffer.alloc(ops.length * 12);
  ops.forEach((op, k) => {
    const p = k * 12;
    opBuf.writeUInt8(op.t, p);
    opBuf.writeUInt32LE(op.o, p + 1);
    opBuf.writeUInt32LE(op.n, p + 5);
  });

  return Buffer.concat([head, opBuf, litBuf]);
}

/**
 * 用旧文件 + 补丁还原新文件，并校验 sha256
 * @throws 旧文件不对/补丁损坏时抛错
 */
function applyDiff(oldBuf, diffBuf) {
  if (diffBuf.length < 48) throw new Error('补丁太短，已损坏');
  if (diffBuf.toString('ascii', 0, 8) !== MAGIC) throw new Error('补丁格式不对');

  const newSize = diffBuf.readUInt32LE(8);
  const opCount = diffBuf.readUInt32LE(12);
  const wantHash = diffBuf.subarray(16, 48);

  const opsStart = 48;
  const dataStart = opsStart + opCount * 12;
  if (diffBuf.length < dataStart) throw new Error('补丁不完整');

  const out = Buffer.alloc(newSize);
  let w = 0;

  for (let k = 0; k < opCount; k++) {
    const p = opsStart + k * 12;
    const t = diffBuf.readUInt8(p);
    const a = diffBuf.readUInt32LE(p + 1);
    const n = diffBuf.readUInt32LE(p + 5);

    if (w + n > newSize) throw new Error('补丁指令越界');

    if (t === 0) {
      if (a + n > oldBuf.length) throw new Error('旧文件版本对不上（长度不足）');
      oldBuf.copy(out, w, a, a + n);
    } else if (t === 1) {
      if (dataStart + a + n > diffBuf.length) throw new Error('补丁数据段不完整');
      diffBuf.copy(out, w, dataStart + a, dataStart + a + n);
    } else {
      throw new Error('未知的补丁指令 ' + t);
    }
    w += n;
  }

  if (w !== newSize) throw new Error('还原长度不符（' + w + ' / ' + newSize + '）');

  const gotHash = crypto.createHash('sha256').update(out).digest();
  if (!gotHash.equals(wantHash)) {
    throw new Error('校验失败：还原出来的文件和发布的不一致');
  }
  return out;
}

module.exports = { makeDiff, applyDiff, BLOCK };