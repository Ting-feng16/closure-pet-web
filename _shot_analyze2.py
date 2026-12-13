import os, glob
from PIL import Image
import numpy as np
from scipy import ndimage

src = os.path.join(os.environ['TEMP'], 'pshot')
files = [f for f in sorted(glob.glob(os.path.join(src, '*.png'))) if os.path.getsize(f) > 2000]
print('frames', len(files))

states = []
worst = []
for i, f in enumerate(files):
    im = Image.open(f).convert('RGBA')
    a = np.asarray(im)
    al = a[:, :, 3]
    rgb = a[:, :, :3].astype(np.int16)
    body = al > 100
    if body.sum() < 2000:
        states.append('EMPTY')
        continue
    dark = body & (rgb.max(axis=2) < 26)
    lab, n = ndimage.label(dark)
    big = int(ndimage.sum(dark, lab, range(1, n + 1)).max()) if n else 0
    lum = float(rgb[body].mean())
    worst.append((big, i, round(lum, 1), int(body.sum())))
    states.append('ok')

worst.sort(reverse=True)
print('top dark-blob frames:', worst[:6])
print('empty frames:', states.count('EMPTY'))
print('body px range:', min(w[3] for w in worst), max(w[3] for w in worst))

# contact sheet of 40 evenly spaced frames
step = max(1, len(files) // 40)
picks = files[::step][:40]
thumbs = []
for f in picks:
    im = Image.open(f).convert('RGBA')
    bg = Image.new('RGBA', im.size, (150, 150, 150, 255))
    bg.alpha_composite(im)
    thumbs.append(bg.convert('RGB').resize((110, 126)))
cols = 8
rows = (len(thumbs) + cols - 1) // cols
sheet = Image.new('RGB', (cols * 110, rows * 126), (50, 50, 50))
for i, t in enumerate(thumbs):
    sheet.paste(t, ((i % cols) * 110, (i // cols) * 126))
out = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_alpha_test\shot2_sheet.png'
sheet.save(out)
print('sheet', out, sheet.size)