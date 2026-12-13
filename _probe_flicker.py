import os
from PIL import Image
import numpy as np

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
BG = 235

for src, label in ((r'assets\anim\base_walk.webp', 'NEW walk'),
                   (r'_orig_anim\base_walk.webp', 'ORIG walk')):
    im = Image.open(os.path.join(root, src))
    n = im.n_frames
    lums = []
    semi = []
    for i in range(n):
        im.seek(i)
        a = np.asarray(im.convert('RGBA'))
        rgb = a[:, :, :3].astype(np.float32)
        al = a[:, :, 3].astype(np.float32)
        body = al > 8
        comp = rgb * (al[..., None] / 255) + BG * (1 - al[..., None] / 255)
        lum = comp.mean(axis=2)
        lums.append(float(lum[body].mean()))
        semi.append(int(((al > 8) & (al < 255)).sum()))
    arr = np.array(lums)
    d = np.abs(np.diff(arr))
    print('==', label, 'n', n)
    print('   lum min %.2f max %.2f mean %.2f' % (arr.min(), arr.max(), arr.mean()))
    print('   biggest frame-to-frame jumps:', [(int(i), round(float(arr[i]), 2), round(float(arr[i+1]), 2)) for i in np.argsort(-d)[:5]])
    print('   semi px min %d max %d' % (min(semi), max(semi)))