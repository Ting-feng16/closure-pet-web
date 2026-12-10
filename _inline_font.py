import base64, re, os

p = 'docs/index.html'
html = open(p, encoding='utf-8').read()
woff = open('docs/ArkPixel-sub.woff2', 'rb').read()
b64 = base64.b64encode(woff).decode()

old_start = html.index('@font-face{')
old_end = html.index('}', old_start) + 1
new = ('@font-face{\n'
       '  font-family:"ArkPixel";\n'
       '  src:url(data:font/woff2;base64,' + b64 + ') format("woff2");\n'
       '  font-display:block;\n'
       '}')
html = html[:old_start] + new + html[old_end:]
open(p, 'w', encoding='utf-8').write(html)
print('inlined', round(len(b64) / 1024.0, 1), 'KB base64, html', round(os.path.getsize(p) / 1024.0, 1), 'KB')