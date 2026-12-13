$ErrorActionPreference = 'Continue'
$py = 'E:\AI\gsv\venv\Scripts\python.exe'
& $py -m pip uninstall -y torch torchaudio 2>&1 | Select-Object -Last 2
"--- 重新安装 ---"
& $py -m pip install --no-deps --no-cache-dir 'E:\AI\wheels\torch-2.5.1+cu121-cp310-cp310-win_amd64.whl' 'E:\AI\wheels\torchaudio-2.5.1+cu121-cp310-cp310-win_amd64.whl' 2>&1 | Select-Object -Last 6
"=== 验证 ==="
& $py -c "import torch; print('torch', torch.__version__, 'cuda', torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else '')" 2>&1 | Select-Object -Last 5