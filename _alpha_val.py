import numpy as np
from PIL import Image

im = Image.open('assets/anim/base_walk.webp')
im.seek(148)
fr = im.convert('RGBA')
a = np.array(fr.split()[3])
rgb = np.array(fr.convert('RGB'))

# 脸中心区域
roi = (185, 105, 250, 165)
sub = a[roi[1]:roi[3], roi[0]:roi[2]]
print('face alpha  min', sub.min(), 'max', sub.max(), 'mean', round(float(sub.mean()), 1))
hist = {}
for v in sub.flatten():
    b = v // 16 * 16
    hist[b] = hist.get(b, 0) + 1
for k in sorted(hist):
    print('  a=%3d-%3d : %5d' % (k, k + 15, hist[k]))

# 合成到深色背景模拟壁纸
colors = [(18, 12, 34), (232, 232, 236)]
tiles = []
for c in colors:
    bg = Image.new('RGB', fr.size, c)
    bg.paste(fr, (0, 0), fr)
    tiles.append(bg.crop((150, 60, 300, 220)).resize((300, 320), Image.NEAREST))
big = Image.new('RGB', (600, 320))
big.paste(tiles[0], (0, 0)); big.paste(tiles[1], (300, 0))
big.save('diag-sim.png')
print('sim ok')