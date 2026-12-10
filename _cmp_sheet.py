from PIL import Image
import json, os

meta = json.load(open('cmp/meta.json', encoding='utf-8'))
tiles = []
for m in meta:
    b = m['b']
    p = 'cmp/s%03d.jpg' % m['i']
    if not os.path.exists(p):
        continue
    im = Image.open(p).convert('RGB')
    W, H = im.size
    sx = W / 1536.0
    sy = H / 864.0
    x0 = max(0, int(b['x'] * sx)); y0 = max(0, int(b['y'] * sy))
    x1 = min(W, int((b['x'] + b['width']) * sx)); y1 = min(H, int((b['y'] + b['height']) * sy))
    if x1 - x0 < 60 or y1 - y0 < 60:
        continue
    t = im.crop((x0, y0, x1, y1))
    t = t.resize((181, 210), Image.LANCZOS)
    tiles.append((m['i'], t))

cols = 8
rows = (len(tiles) + cols - 1) // cols
big = Image.new('RGB', (181 * cols, 210 * rows), (20, 16, 28))
for k, (i, t) in enumerate(tiles):
    big.paste(t, ((k % cols) * 181, (k // cols) * 210))
big.save('diag-cmp.png')
print('tiles', len(tiles))