$ErrorActionPreference = 'Continue'
$env:PATH = 'C:\Windows\System32;' + $env:PATH
$u = 'https://mirrors.aliyun.com/pytorch-wheels/cu121/torch-2.5.1+cu121-cp310-cp310-win_amd64.whl'
$full = 'E:\AI\wheels\torch-2.5.1+cu121-cp310-cp310-win_amd64.whl'
$partDir = 'E:\AI\wheels\parts'
New-Item -ItemType Directory -Force -Path $partDir | Out-Null

# 总大小
$req = [System.Net.HttpWebRequest]::Create($u)
$req.Method = 'HEAD'
$req.UserAgent = 'curl/8'
$res = $req.GetResponse()
$total = [int64]$res.Headers['Content-Length']
$res.Close()
"总大小 $([math]::Round($total/1MB,1)) MB"

$done = 0
if (Test-Path $full) { $done = (Get-Item $full).Length }
"已有 $([math]::Round($done/1MB,1)) MB"

$N = 8
$remain = $total - $done
if ($remain -gt 0) {
  $chunk = [math]::Ceiling($remain / $N)
  $procs = @()
  for ($i = 0; $i -lt $N; $i++) {
    $s = $done + $i * $chunk
    $e = [math]::Min($done + ($i + 1) * $chunk - 1, $total - 1)
    if ($s -gt $e) { continue }
    $out = "$partDir\p$i"
    if ((Test-Path $out) -and ((Get-Item $out).Length -eq ($e - $s + 1))) { "段 $i 已完成"; continue }
    $args = @('-s', '-L', '--retry', '5', '--retry-delay', '2', '-r', "$s-$e", '-o', $out, $u)
    $procs += Start-Process -FilePath 'curl.exe' -ArgumentList $args -PassThru -NoNewWindow
    "段 $i 启动 $([math]::Round(($e-$s+1)/1MB,1)) MB"
  }
  $procs | Wait-Process
  "所有段下载结束"
}

# 拼接
$tmp = 'E:\AI\wheels\torch_full.whl'
if (Test-Path $tmp) { Remove-Item $tmp -Force }
$dst = [IO.File]::Create($tmp)
if ($done -gt 0) {
  $src = [IO.File]::OpenRead($full)
  $src.CopyTo($dst)
  $src.Close()
}
for ($i = 0; $i -lt $N; $i++) {
  $p = "$partDir\p$i"
  if (Test-Path $p) {
    $s = [IO.File]::OpenRead($p)
    $s.CopyTo($dst)
    $s.Close()
  }
}
$dst.Close()
$len = (Get-Item $tmp).Length
"拼接结果 $([math]::Round($len/1MB,1)) MB / 目标 $([math]::Round($total/1MB,1)) MB"
if ($len -eq $total) {
  Move-Item $tmp $full -Force
  Remove-Item $partDir -Recurse -Force
  'torch wheel 完整'
} else { '!! 大小不符，保留分片' }