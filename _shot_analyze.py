import os, glob
from PIL import Image
import numpy as np
from scipy import ndimage

src = os.path.join(os.environ['TEMP'], 'pshot')
files = [f for f in sorted(glob.glob(os.path.join(src, '*.png'))) if os.path.getsize(f) > 2000]
print('frames', len(files))

rows = []
thumbs = []
for i, f in enumerate(files):
    im = Image.open(f).convert('RGBA')
    a = np.asarray(im)
    rgb = a[:, :, :3].astype(np.int16)
    al = a[:, :, 3]
    dark = (al > 200) & (rgb.max(axis=2) < 32)
    lab, n = ndimage.label(dark)
    if n:
        sizes = ndimage.sum(dark, lab, range(1, n + 1))
        big = int(sizes.max())
    else:
        big = 0
    rows.append((i, int(dark.sum()), big))
    # thumb on gray bg
    bg = Image.new('RGBA', im.size, (150, 150, 150, 255))
    bg.alpha_composite(im)
    thumbs.append(bg.convert('RGB').resize((120, 137)))

print('idx  darkpx  maxblob')
for r in rows:
    print('%3d %7d %7d' % r)

cols = 8
w, h = thumbs[0].size
Rows = (len(thumbs) + cols - 1) // cols
sheet = Image.new('RGB', (cols * w, Rows * h), (60, 60, 60))
for i, t in enumerate(thumbs):
    sheet.paste(t, ((i % cols) * w, (i // cols) * h))
out = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_alpha_test\shot_sheet.png'
sheet.save(out)
print('sheet', out, sheet.size)