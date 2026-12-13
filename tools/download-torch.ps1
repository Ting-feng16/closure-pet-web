$ErrorActionPreference = 'Continue'
$env:PATH = 'C:\Windows\System32;' + $env:PATH
$w = 'E:\AI\wheels'
New-Item -ItemType Directory -Force -Path $w | Out-Null
$list = @(
  @{ u = 'https://mirrors.aliyun.com/pytorch-wheels/cu121/torch-2.5.1+cu121-cp310-cp310-win_amd64.whl'; o = "$w\torch-2.5.1+cu121-cp310-cp310-win_amd64.whl" },
  @{ u = 'https://mirrors.aliyun.com/pytorch-wheels/cu121/torchaudio-2.5.1+cu121-cp310-cp310-win_amd64.whl'; o = "$w\torchaudio-2.5.1+cu121-cp310-cp310-win_amd64.whl" }
)
foreach ($f in $list) {
  "[start] $([IO.Path]::GetFileName($f.o))"
  & curl.exe -L -C - --retry 5 --retry-delay 3 -s -o $f.o $f.u
  "  exit=$LASTEXITCODE size=$([math]::Round((Get-Item $f.o -ErrorAction SilentlyContinue).Length/1MB,1))MB"
}
'wheels done'