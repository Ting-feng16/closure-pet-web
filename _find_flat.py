import os
from PIL import Image
import numpy as np
from scipy import ndimage

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'


def load(p, i=0):
    im = Image.open(p)
    im.seek(i)
    return np.asarray(im.convert('RGBA'))


n = load(os.path.join(root, 'assets', 'anim', 'base_idle.webp'))
rgb = n[:, :, :3].astype(np.int16)
al = n[:, :, 3]
v = rgb.max(axis=2)

dark = (al > 200) & (v < 55)
lab, cnt = ndimage.label(dark)
objs = ndimage.find_objects(lab)
print('blocks (flat = dead-black look):')
for k in range(cnt):
    sl = objs[k]
    if sl is None:
        continue
    m = lab[sl] == k + 1
    area = int(m.sum())
    if area < 250:
        continue
    h = sl[0].stop - sl[0].start
    w = sl[1].stop - sl[1].start
    vals = v[sl][m]
    print('  area %-5d %2dx%-2d at (%d,%d)  mean %.0f std %.1f' %
          (area, w, h, sl[1].start, sl[0].start, vals.mean(), vals.std()))