import numpy as np
from PIL import Image
import sys
sys.path.insert(0, '.')
from _fix_alpha import holes

src = 'assets/anim_orig/celebrate.webp'
im = Image.open(src)
im.seek(60)
arr = np.array(im.convert('RGBA'))
a = arr[:, :, 3]
inner = holes(a)
print('inner total', int(inner.sum()))
for lo, hi in [(0, 40), (40, 100), (100, 140), (140, 180), (180, 220), (220, 250)]:
    m = inner & (a >= lo) & (a < hi)
    c = int(m.sum())
    if c:
        ys, xs = np.where(m)
        rgb = arr[:, :, :3][m]
        print('  a=%3d-%3d n=%-6d bbox=(%d,%d)-(%d,%d) meanRGB=%s' % (
            lo, hi, c, xs.min(), ys.min(), xs.max(), ys.max(),
            ','.join(str(int(v)) for v in rgb.mean(axis=0))))
low = inner & (a < 140)
if low.sum():
    ys, xs = np.where(low)
    print('low-alpha hole bbox', xs.min(), ys.min(), xs.max(), ys.max())