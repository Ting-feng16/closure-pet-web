$ErrorActionPreference = 'Continue'
$py = 'E:\AI\gsv\venv\Scripts\python.exe'
Set-Location 'E:\AI\gsv\GPT-SoVITS'
$env:PATH = 'E:\AI\bin;C:\Windows\System32;' + $env:PATH
"--- 安装 requirements.txt ---"
& $py -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple --cache-dir E:\AI\pipcache 2>&1 | Select-Object -Last 25
"=== 结束 ==="