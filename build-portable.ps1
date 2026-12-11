# 把 ClosurePetWeb 打成免安装绿色版（Electron 运行时 + app 目录）
$ErrorActionPreference = 'Stop'

$APP   = "C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb"
$DIST  = "C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\dist"
$RUNT  = Join-Path $APP "node_modules\electron\dist"
$OUT   = Join-Path $DIST "可露希尔桌宠Web"
$APPDIR = Join-Path $OUT "resources\app"

if (Test-Path $DIST) { Remove-Item $DIST -Recurse -Force }
New-Item -ItemType Directory -Path $APPDIR -Force | Out-Null

# 1) 运行时
Copy-Item "$RUNT\*" $OUT -Recurse -Force
Remove-Item (Join-Path $OUT "resources\default_app.asar") -ErrorAction SilentlyContinue
Remove-Item (Join-Path $OUT "debug.log") -ErrorAction SilentlyContinue

# 2) 应用代码
$files = @("main.js","preload.js","update-preload.js","menu-preload.js","chat-preload.js","index.html","bubble.html","chat.html","panel.html","update.html","menu.html","plate.html","package.json","version.json","winprobe.ps1")
foreach ($f in $files) { Copy-Item (Join-Path $APP $f) $APPDIR -Force }
Copy-Item (Join-Path $APP "src") $APPDIR -Recurse -Force
Copy-Item (Join-Path $APP "ai") $APPDIR -Recurse -Force
Copy-Item (Join-Path $APP "assets") $APPDIR -Recurse -Force

# 3) 去掉开发态字段，保留 name/version 供 app.getVersion 用
$pkg = Get-Content (Join-Path $APPDIR "package.json") -Raw | ConvertFrom-Json
$newPkg = [ordered]@{
  name = "closure-pet-web"
  productName = "可露希尔桌宠"
  version = "4.2.0"
  description = "可露希尔桌宠 · Electron 版"
  main = "main.js"
}
($newPkg | ConvertTo-Json) | Set-Content (Join-Path $APPDIR "package.json") -Encoding utf8

# 4) 改 exe 名字
Rename-Item (Join-Path $OUT "electron.exe") "可露希尔桌宠.exe"

# 5) 写入图标与版本信息（公司/产品/版本号）
$exePath = Join-Path $OUT "可露希尔桌宠.exe"
Push-Location $APP
& node (Join-Path $APP "build-resource.js") $exePath (Join-Path $APP "assets\res\app.ico")
Pop-Location

# 6) 统计
$size = (Get-ChildItem $OUT -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
Write-Output ("DIST_OK {0:N1} MB -> {1}" -f $size, $OUT)
Get-ChildItem $OUT | Select-Object Name | ForEach-Object { $_.Name }