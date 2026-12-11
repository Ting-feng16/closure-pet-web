// 极简 ZIP 读写，零依赖（只用 Node 自带的 zlib）
// 只支持 store(0) / deflate(8)，不支持 ZIP64 —— 补丁包远到不了 4GB
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

// 从中央目录读出全部条目
function readEntries(buf) {
  // 从末尾往前找 EOCD，注释最长 65535
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 zip：找不到中央目录');

  const total = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  const out = [];

  for (let i = 0; i < total; i++) {
    if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== SIG_CEN) {
      throw new Error('中央目录损坏，偏移 ' + ptr);
    }
    const flags = buf.readUInt16LE(ptr + 8);
    const method = buf.readUInt16LE(ptr + 10);
    const crc = buf.readUInt32LE(ptr + 16);
    const compSize = buf.readUInt32LE(ptr + 20);
    const size = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const cmtLen = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const nameBuf = buf.subarray(ptr + 46, ptr + 46 + nameLen);
    // bit 11 = UTF-8 文件名
    const name = (flags & 0x800) ? nameBuf.toString('utf8') : nameBuf.toString('latin1');
    out.push({ name, method, crc, compSize, size, localOff });
    ptr += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

// 把 zip 解到指定目录，返回写出的文件列表
function extractZip(zipPath, outDir) {
  const buf = fs.readFileSync(zipPath);
  const entries = readEntries(buf);
  const written = [];
  const root = path.resolve(outDir);

  for (const e of entries) {
    const name = e.name.replace(/\\/g, '/');
    if (!name || name.endsWith('/')) continue;

    // 防路径穿越：不允许绝对路径和 ..
    const dest = path.resolve(root, name);
    if (dest !== root && !dest.startsWith(root + path.sep)) {
      throw new Error('补丁里有越界路径，拒绝解压: ' + e.name);
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });

    // 定位真实数据：本地头长度不固定，必须重新读一次
    const lo = e.localOff;
    if (buf.readUInt32LE(lo) !== SIG_LOC) throw new Error('本地头损坏: ' + e.name);
    const lnLen = buf.readUInt16LE(lo + 26);
    const leLen = buf.readUInt16LE(lo + 28);
    const start = lo + 30 + lnLen + leLen;
    const raw = buf.subarray(start, start + e.compSize);

    let data;
    if (e.method === 0) data = raw;
    else if (e.method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error('不支持的压缩方式 ' + e.method + ': ' + e.name);

    if (data.length !== e.size) {
      throw new Error('解压后大小不符: ' + e.name + ' 期望 ' + e.size + ' 实际 ' + data.length);
    }
    fs.writeFileSync(dest, data);
    written.push(name);
  }
  return written;
}

// files: [{ name, data: Buffer }] -> 返回 zip 的 Buffer
function createZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const raw = f.data;
    const crc = zlib.crc32(raw);
    const comp = zlib.deflateRawSync(raw, { level: 9 });
    const useDef = comp.length < raw.length;
    const body = useDef ? comp : raw;
    const method = useDef ? 8 : 0;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(SIG_LOC, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);   // UTF-8 标志
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0x21, 12);    // 1980-01-01 固定值
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(SIG_CEN, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0x21, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);

    parts.push(lh, nameBuf, body);
    central.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + body.length;
  }

  const cenBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cenBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...parts, cenBuf, eocd]);
}

// 递归列出目录下所有文件，返回 {相对路径: 绝对路径}
function walk(dir, base) {
  base = base || dir;
  const out = {};
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) Object.assign(out, walk(full, base));
    else if (ent.isFile()) out[path.relative(base, full).replace(/\\/g, '/')] = full;
  }
  return out;
}

module.exports = { extractZip, createZip, readEntries, walk };