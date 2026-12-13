$ErrorActionPreference = 'Continue'
$env:PATH = 'C:\Windows\System32;' + $env:PATH
$base = 'https://www.modelscope.cn/models/AI-ModelScope/GPT-SoVITS/resolve/master/'
$dst = 'E:\AI\gsv\GPT-SoVITS\GPT_SoVITS\pretrained_models'
New-Item -ItemType Directory -Force -Path $dst | Out-Null
New-Item -ItemType Directory -Force -Path "$dst\chinese-hubert-base" | Out-Null
New-Item -ItemType Directory -Force -Path "$dst\chinese-roberta-wwm-ext-large" | Out-Null
New-Item -ItemType Directory -Force -Path "$dst\sv" | Out-Null

$files = @(
  @{ u = 's1bert25hz-2kh-longer-epoch%3D68e-step%3D50232.ckpt'; o = "$dst\s1bert25hz-2kh-longer-epoch=68e-step=50232.ckpt"; s = 155093966 },
  @{ u = 'v2Pro/s2Gv2Pro.pth'; o = "$dst\s2Gv2Pro.pth"; s = 162303657 },
  @{ u = 'v2Pro/s2Dv2Pro.pth'; o = "$dst\s2Dv2Pro.pth"; s = 126431971 },
  @{ u = 'chinese-hubert-base/config.json'; o = "$dst\chinese-hubert-base\config.json"; s = 1449 },
  @{ u = 'chinese-hubert-base/preprocessor_config.json'; o = "$dst\chinese-hubert-base\preprocessor_config.json"; s = 212 },
  @{ u = 'chinese-hubert-base/pytorch_model.bin'; o = "$dst\chinese-hubert-base\pytorch_model.bin"; s = 188811417 },
  @{ u = 'chinese-roberta-wwm-ext-large/config.json'; o = "$dst\chinese-roberta-wwm-ext-large\config.json"; s = 963 },
  @{ u = 'chinese-roberta-wwm-ext-large/tokenizer.json'; o = "$dst\chinese-roberta-wwm-ext-large\tokenizer.json"; s = 268962 },
  @{ u = 'chinese-roberta-wwm-ext-large/pytorch_model.bin'; o = "$dst\chinese-roberta-wwm-ext-large\pytorch_model.bin"; s = 651225145 },
  @{ u = 'sv/pretrained_eres2netv2w24s4ep4.ckpt'; o = "$dst\sv\pretrained_eres2netv2w24s4ep4.ckpt"; s = 107528697 }
)

foreach ($f in $files) {
  $ok = $false
  if ((Test-Path $f.o) -and ((Get-Item $f.o).Length -eq $f.s)) { "$([IO.Path]::GetFileName($f.o)) 已完整，跳过"; continue }
  for ($i = 1; $i -le 3 -and -not $ok; $i++) {
    "[$i] 下载 $($f.u)"
    & curl.exe -L --retry 3 --retry-delay 2 -s -o $f.o "$base$($f.u)"
    if ((Test-Path $f.o) -and ((Get-Item $f.o).Length -eq $f.s)) { $ok = $true; "  完成 $([math]::Round($f.s/1MB,1)) MB" }
    else { "  大小不符：$((Get-Item $f.o -ErrorAction SilentlyContinue).Length)" }
  }
  if (-not $ok) { "!! 失败 $($f.u)" }
}
'全部结束'
Get-ChildItem -Recurse $dst | Where-Object { -not $_.PSIsContainer } | ForEach-Object { "{0,12:N0}  {1}" -f $_.Length, $_.FullName.Replace($dst,'') }