import numpy as np
from PIL import Image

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

im = Image.open('assets/anim/base_walk.webp')
im.seek(148)
fr = im.convert('RGBA')
arr = np.array(fr)
alpha = arr[:, :, 3]
inner = holes(alpha)
arr[inner, 3] = 255
fixed = Image.fromarray(arr, 'RGBA')

tiles = []
for src in [fr, fixed]:
    for c in [(18, 12, 34), (232, 232, 236)]:
        bg = Image.new('RGB', src.size, c)
        bg.paste(src, (0, 0), src)
        tiles.append(bg.crop((150, 60, 300, 220)).resize((300, 320), Image.NEAREST))

big = Image.new('RGB', (1200, 320))
for k, t in enumerate(tiles):
    big.paste(t, (k * 300, 0))
big.save('diag-fix.png')
print('fixed pixels', int(inner.sum()))