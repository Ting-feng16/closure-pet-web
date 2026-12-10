import re, os, subprocess, sys

html = open('docs/index.html', encoding='utf-8').read()
# 只取可见文本 + 可能动态写入的字符
chars = set(html)
chars |= set('0123456789.vV－—·×/()[]【】「」『』：；，。！？、%+-→←↑↓')
chars |= set('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ')
chars = {c for c in chars if ord(c) >= 32}
text = ''.join(sorted(chars))
print('unique chars', len(text))

open('docs/_charset.txt', 'w', encoding='utf-8').write(text)
cmd = [
    r'D:\python\python.exe', '-m', 'fontTools.subset',
    'assets/fonts/ArkPixel12.ttf',
    '--text-file=docs/_charset.txt',
    '--output-file=docs/ArkPixel-sub.woff2',
    '--flavor=woff2',
    '--layout-features=*',
    '--no-hinting',
]
r = subprocess.run(cmd, capture_output=True, text=True)
print(r.returncode, r.stdout[-400:], r.stderr[-400:])
if os.path.exists('docs/ArkPixel-sub.woff2'):
    print('size', round(os.path.getsize('docs/ArkPixel-sub.woff2') / 1024.0, 1), 'KB')