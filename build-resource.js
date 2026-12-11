// 把 electron.exe 的图标与版本信息换成可露希尔的
// 用法：node build-resource.js <exe路径> <ico路径>
const fs = require('fs');
const path = require('path');
const ResEdit = require('resedit');

const exePath = process.argv[2];
const icoPath = process.argv[3] || path.join(__dirname, 'assets', 'res', 'app.ico');

if (!exePath || !fs.existsSync(exePath)) {
  console.error('EXE_NOT_FOUND', exePath);
  process.exit(1);
}
if (!fs.existsSync(icoPath)) {
  console.error('ICO_NOT_FOUND', icoPath);
  process.exit(1);
}

const data = fs.readFileSync(exePath);
const exe = ResEdit.NtExecutable.from(data, { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);

// ── 图标 ──
const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  1,
  1033,
  iconFile.icons.map((i) => i.data)
);

// ── 版本信息 ──
// 版本号跟着 package.json 走；同一版本重复构建结果完全一致（已实测幂等），
// 所以只要版本没变，exe 的字节就不会变，增量包就不会把它算进去
let pkgVer = '4.1.0';
try {
  pkgVer = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || pkgVer;
} catch (_) {}
const [vMaj, vMin, vPat] = pkgVer.split('.').map((n) => parseInt(n, 10) || 0);

const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
const vi = viList[0];
if (vi) {
  vi.setFileVersion(vMaj, vMin, vPat, 0);
  vi.setProductVersion(vMaj, vMin, vPat, 0);
  const lang = 1033;
  vi.removeStringValue(lang, 'OriginalFilename');
  vi.setStringValues({ lang, codepage: 1200 }, {
    CompanyName: 'Closure · R.I.',
    FileDescription: '可露希尔桌宠',
    FileVersion: pkgVer,
    InternalName: 'closure-pet',
    LegalCopyright: '© 2026 可露希尔桌宠',
    OriginalFilename: '可露希尔桌宠.exe',
    ProductName: '可露希尔桌宠',
    ProductVersion: pkgVer,
  });
  vi.outputToResourceEntries(res.entries);
}

res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('RES_OK', path.basename(exePath));