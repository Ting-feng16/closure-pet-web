$ErrorActionPreference = 'Continue'
$py = 'E:\AI\gsv\venv\Scripts\python.exe'
$root = 'E:\AI\gsv\GPT-SoVITS'
Set-Location $root
$env:PATH = 'E:\AI\bin;C:\Windows\System32;' + $env:PATH
$env:PYTHONPATH = "$root;$root\GPT_SoVITS"
$env:inp_text = 'E:/AI/gsv/dataset/closure.list'
$env:inp_wav_dir = 'E:/AI/gsv/dataset/closure'
$env:exp_name = 'closure'
$env:opt_dir = "$root/logs/closure"
$env:bert_pretrained_dir = "$root/GPT_SoVITS/pretrained_models/chinese-roberta-wwm-ext-large"
$env:cnhubert_base_dir = "$root/GPT_SoVITS/pretrained_models/chinese-hubert-base"
$env:i_part = '0'
$env:all_parts = '1'
$env:_CUDA_VISIBLE_DEVICES = '0'
$env:is_half = 'True'

"=== 1-get-text ==="
& $py -s GPT_SoVITS/prepare_datasets/1-get-text.py 2>&1 | Select-Object -Last 5
"exit=$LASTEXITCODE"
$t = "$root/logs/closure/2-name2text-0.txt"
if (Test-Path $t) {
  Copy-Item $t "$root/logs/closure/2-name2text.txt" -Force
  "name2text 行数: $((Get-Content $t).Count)"
} else { '!! 未生成 name2text' }

"=== 2-get-hubert ==="
& $py -s GPT_SoVITS/prepare_datasets/2-get-hubert-wav32k.py 2>&1 | Select-Object -Last 5
"exit=$LASTEXITCODE"
$h = "$root/logs/closure/4-cnhubert"
if (Test-Path $h) { "cnhubert 文件数: $((Get-ChildItem $h -File).Count)" }
$w = "$root/logs/closure/5-wav32k"
if (Test-Path $w) { "wav32k 文件数: $((Get-ChildItem $w -File).Count)" }
'=== 预处理结束 ==='