# 把 ClosurePetWeb 打成免安装绿色版（Electron 运行时 + app 目录 + 启动器）
# 用法: pwsh -NoProfile -File build-portable.ps1 [-NewExe]
#   -NewExe  强制重建主程序 exe（改了版本号/图标时才需要）
#            不加则复用 build\cache 里的 exe，保证字节不变、增量包不把它算进去
param([switch]$NewExe)

$ErrorActionPreference = 'Stop'

$APP    = "C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb"
$DIST   = Join-Path $APP "dist"
$RUNT   = Join-Path $APP "node_modules\electron\dist"
$OUT    = Join-Path $DIST "可露希尔桌宠Web"
$APPDIR = Join-Path $OUT "resources\app"

$ver = (Get-Content (Join-Path $APP "package.json") -Raw | ConvertFrom-Json).version
if (-not $ver) { throw 'package.json 里读不到 version' }
Write-Output "构建版本: $ver"

# 0) 先确认没有残留进程占着 dist
$busy = Get-Process -Name '可露希尔桌宠','可露希尔启动器' -ErrorAction SilentlyContinue
if ($busy) { throw '桌宠还在运行，先退出再打包（否则 dist 删不掉）' }

if (Test-Path $DIST) { Remove-Item $DIST -Recurse -Force }
New-Item -ItemType Directory -Path $APPDIR -Force | Out-Null

# 1) 运行时
Copy-Item "$RUNT\*" $OUT -Recurse -Force
Remove-Item (Join-Path $OUT "resources\default_app.asar") -ErrorAction SilentlyContinue
Remove-Item (Join-Path $OUT "debug.log") -ErrorAction SilentlyContinue

# 2) 应用代码（lib 是更新器，必须进包）
$files = @("main.js","preload.js","update-preload.js","menu-preload.js","chat-preload.js","index.html","bubble.html","chat.html","panel.html","update.html","menu.html","plate.html","boot.html","package.json","version.json","winprobe.ps1")
foreach ($f in $files) { Copy-Item (Join-Path $APP $f) $APPDIR -Force }
foreach ($d in @("src","ai","lib","assets")) {
  Copy-Item (Join-Path $APP $d) $APPDIR -Recurse -Force
}

# 2.5) 运行时第三方模块：只有语音合成用到的 msedge-tts 依赖树，单独 vendor 一份
#      不直接拷主 node_modules，否则会把 electron 本体几百 MB 也带进去
$vendor = Join-Path $APP "build\vendor"
$vendorMod = Join-Path $vendor "node_modules\msedge-tts"
if (-not (Test-Path $vendorMod)) {
  New-Item -ItemType Directory -Path $vendor -Force | Out-Null
  Push-Location $vendor
  & npm i msedge-tts --omit=dev --no-fund --no-audit --loglevel=error
  Pop-Location
  if (-not (Test-Path $vendorMod)) { throw 'vendor 安装 msedge-tts 失败' }
}
Copy-Item (Join-Path $vendor "node_modules") (Join-Path $APPDIR "node_modules") -Recurse -Force

# 3) 重写 package.json：去掉开发态字段，保留 name/version 给 app.getVersion 用
$srcPkg = Get-Content (Join-Path $APP "package.json") -Raw | ConvertFrom-Json
$newPkg = [ordered]@{
  name = "closure-pet-web"
  productName = "可露希尔桌宠"
  version = $ver
  description = "可露希尔桌宠 · Electron 版"
  main = "main.js"
}
($newPkg | ConvertTo-Json) | Set-Content (Join-Path $APPDIR "package.json") -Encoding utf8

# 4) 主程序 exe：优先复用缓存，保证同一版本字节完全一致
Rename-Item (Join-Path $OUT "electron.exe") "可露希尔桌宠.exe"
$exePath = Join-Path $OUT "可露希尔桌宠.exe"
$cacheDir = Join-Path $APP "build\cache"
$cacheExe = Join-Path $cacheDir "可露希尔桌宠.exe"

if ((-not $NewExe) -and (Test-Path $cacheExe)) {
  Copy-Item $cacheExe $exePath -Force
  Write-Output "EXE_FROM_CACHE（沿用上次的 exe，字节不变，增量包不会包含它）"
} else {
  Push-Location $APP
  & node (Join-Path $APP "build-resource.js") $exePath (Join-Path $APP "assets\res\app.ico")
  Pop-Location
  New-Item -ItemType Directory -Path $cacheDir -Force | Out-Null
  Copy-Item $exePath $cacheExe -Force
  Write-Output "EXE_REBUILT（已更新缓存）"
}

# 5) 启动器
& pwsh -NoProfile -File (Join-Path $APP "build-launcher.ps1") -Out (Join-Path $OUT "可露希尔启动器.exe")

# 6) 统计
$size = (Get-ChildItem $OUT -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
$launcher = Get-Item (Join-Path $OUT "可露希尔启动器.exe")
Write-Output ("DIST_OK {0:N1} MB / 启动器 {1:N0} KB -> {2}" -f $size, ($launcher.Length / 1KB), $OUT)