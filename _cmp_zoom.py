from PIL import Image
import json, os

meta = json.load(open('cmp/meta.json', encoding='utf-8'))
picks = [5, 12, 20, 28, 35]
tiles = []
for m in meta:
    if m['i'] not in picks:
        continue
    b = m['b']
    p = 'cmp/s%03d.jpg' % m['i']
    im = Image.open(p).convert('RGB')
    W, H = im.size
    sx = W / 1536.0
    sy = H / 864.0
    x0 = max(0, int(b['x'] * sx)); y0 = max(0, int(b['y'] * sy))
    x1 = min(W, int((b['x'] + b['width']) * sx)); y1 = min(H, int((b['y'] + b['height']) * sy))
    t = im.crop((x0, y0, x1, y1)).crop((0, 0, min(120, x1 - x0), min(110, y1 - y0)))
    t = t.resize((t.width * 4, t.height * 4), Image.NEAREST)
    tiles.append((m['i'], t))

big = Image.new('RGB', (sum(t.width for _, t in tiles), max(t.height for _, t in tiles)), (20, 16, 28))
x = 0
for i, t in tiles:
    big.paste(t, (x, 0))
    x += t.width
big.save('diag-cmp-face.png')
print(big.size)