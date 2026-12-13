import os
from PIL import Image
import numpy as np

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'


def load(p, i=0):
    im = Image.open(p)
    im.seek(i)
    return np.asarray(im.convert('RGBA'))


o = None
n = load(os.path.join(root, 'assets', 'anim', 'base_idle.webp'))

tiles = []
for arr in (n,):
    im = Image.fromarray(arr, 'RGBA')
    bg = Image.new('RGBA', im.size, (225, 225, 225, 255))
    bg.alpha_composite(im)
    tiles.append(bg.convert('RGB').resize((im.width * 2, im.height * 2), Image.NEAREST))

W = sum(t.width for t in tiles) + 16
H = max(t.height for t in tiles)
cv = Image.new('RGB', (W, H), (255, 255, 255))
x = 0
for t in tiles:
    cv.paste(t, (x, 0))
    x += t.width + 16
cv.save(os.path.join(root, '_alpha_test', 'full_cmp.png'))
print('saved', cv.size)

# locate square black blocks (area 200-1200, near-square) in new asset
rgb = n[:, :, :3].astype(np.int16)
al = n[:, :, 3]
dark = (al > 200) & (rgb.max(axis=2) < 40)
from scipy import ndimage
lab, cnt = ndimage.label(dark)
objs = ndimage.find_objects(lab)
print('candidate blocks:')
for k in range(cnt):
    sl = objs[k]
    area = int((lab[sl] == k + 1).sum())
    h = sl[0].stop - sl[0].start
    w = sl[1].stop - sl[1].start
    if area > 180 and 0.5 < w / max(h, 1) < 2.0 and w < 60:
        print('   area %-5d %dx%d at x=%d y=%d' % (area, w, h, sl[1].start, sl[0].start))