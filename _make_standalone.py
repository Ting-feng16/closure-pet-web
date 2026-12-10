import base64, os, io
from PIL import Image

src = 'docs/index.html'
out = '可露希尔桌宠-发布页.html'
html = open(src, encoding='utf-8').read()

im = Image.open('docs/icon.png').convert('RGBA')
buf = io.BytesIO()
q = im.quantize(colors=200, method=Image.FASTOCTREE).convert('RGBA')
q.save(buf, 'PNG', optimize=True)
png = buf.getvalue()
b64 = base64.b64encode(png).decode()
html = html.replace('src="icon.png"', 'src="data:image/png;base64,' + b64 + '"')
html = html.replace('href="icon.png"', 'href="data:image/png;base64,' + b64 + '"')

open(out, 'w', encoding='utf-8').write(html)
print('icon', round(len(png) / 1024.0, 1), 'KB ->', round(os.path.getsize(out) / 1024.0, 1), 'KB total')