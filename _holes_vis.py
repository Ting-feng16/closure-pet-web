import numpy as np
from PIL import Image
import sys

def holes(alpha, thr=250):
    low = alpha < thr
    reach = np.zeros_like(low)
    reach[0, :] = low[0, :]; reach[-1, :] = low[-1, :]
    reach[:, 0] = low[:, 0]; reach[:, -1] = low[:, -1]
    for _ in range(2000):
        n = reach.copy()
        n[1:, :] |= reach[:-1, :]
        n[:-1, :] |= reach[1:, :]
        n[:, 1:] |= reach[:, :-1]
        n[:, :-1] |= reach[:, 1:]
        n &= low
        if (n == reach).all():
            break
        reach = n
    return low & ~reach

src = sys.argv[1] if len(sys.argv) > 1 else 'assets/anim/base_walk.webp'
idx = [int(x) for x in sys.argv[2].split(',')] if len(sys.argv) > 2 else [148, 68, 134, 39]
im = Image.open(src)
tiles = []
for i in idx:
    im.seek(i)
    fr = im.convert('RGBA')
    rgb = np.array(fr.convert('RGB'))
    a = np.array(fr.split()[3])
    inner = holes(a)
    out = rgb.copy()
    out[inner] = [255, 0, 0]
    t = Image.fromarray(out).crop((110, 20, 330, 380))
    tiles.append(t)
w = sum(t.width for t in tiles)
big = Image.new('RGB', (w, 360), (0, 0, 0))
x = 0
for t in tiles:
    big.paste(t, (x, 0)); x += t.width
big.save('diag-holes.png')
print('ok', idx)