# 编译启动器（C#，约 30 KB，不依赖 Electron 运行时）
param([string]$Out = '')

$ErrorActionPreference = 'Stop'
$APP = Split-Path -Parent $MyInvocation.MyCommand.Path

$CSC = @(
  'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe',
  'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $CSC) { throw '找不到 csc.exe（.NET Framework 4.x 编译器）' }

if (-not $Out) {
  $Out = Join-Path $APP 'dist\可露希尔桌宠Web\可露希尔启动器.exe'
}

$src = Join-Path $APP 'launcher\Launcher.cs'
if (-not (Test-Path $src)) { throw "缺少源码：$src" }

# 先编到临时英文名，再搬到目标位置（避开 csc 对中文输出路径的兼容问题）
$tmp = Join-Path $env:TEMP ('launcher_' + [Guid]::NewGuid().ToString('N').Substring(0, 8) + '.exe')
$ico = Join-Path $APP 'assets\res\app.ico'

$cscArgs = @('/nologo', '/target:winexe', '/platform:anycpu', '/optimize+')
if (Test-Path $ico) { $cscArgs += "/win32icon:$ico" }
$cscArgs += "/out:$tmp"
$cscArgs += $src

& $CSC @cscArgs
if ($LASTEXITCODE -ne 0) { throw "编译失败，退出码 $LASTEXITCODE" }

$dir = Split-Path -Parent $Out
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
Copy-Item $tmp $Out -Force
Remove-Item $tmp -Force -ErrorAction SilentlyContinue

$f = Get-Item $Out
Write-Output ("LAUNCHER_OK {0:N1} KB -> {1}" -f ($f.Length / 1KB), $Out)