import os
from PIL import Image
import numpy as np
from scipy import ndimage

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
names = ['base_idle', 'base_walk', 'base_sit', 'base_sleep', 'base_tap']

for nm in names:
    p = os.path.join(root, 'assets', 'anim', nm + '.webp')
    im = Image.open(p)
    n = im.n_frames
    hits = []
    for i in range(n):
        im.seek(i)
        a = np.asarray(im.convert('RGBA'))
        rgb = a[:, :, :3].astype(np.int16)
        al = a[:, :, 3]
        dark = (al > 200) & (rgb.max(axis=2) < 30)
        lab, cnt = ndimage.label(dark)
        if not cnt:
            continue
        objs = ndimage.find_objects(lab)
        for k in range(cnt):
            sl = objs[k]
            if sl is None:
                continue
            area = int((lab[sl] == k + 1).sum())
            if area > 120:
                h = sl[0].stop - sl[0].start
                w = sl[1].stop - sl[1].start
                hits.append((i, area, w, h, sl[1].start, sl[0].start))
    print('==', nm, 'frames', n, 'big-black blocks:', len(hits))
    for h in hits[:8]:
        print('   f%-3d area %-5d %dx%d at %d,%d' % h)
    if hits:
        arr = np.array([h[1] for h in hits])
        print('   area median %d max %d' % (int(np.median(arr)), int(arr.max())))