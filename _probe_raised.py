import numpy as np, os
from PIL import Image, ImageSequence
from scipy import ndimage as ndi
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
for nm, lim in (('base_walk.webp',80),('base_idle.webp',120)):
    im = Image.open(os.path.join(ROOT,'_orig_anim',nm))
    rows=[]
    for i, fr in enumerate(ImageSequence.Iterator(im)):
        if i>=lim: break
        a = np.asarray(fr.convert('RGBA'))
        al=a[:,:,3]; rgb=a[:,:,:3]
        raised = (al>8)&(al<235)
        dark = raised & (rgb.max(axis=2)<40)
        rows.append((i, int(raised.sum()), int(dark.sum())))
    rows.sort(key=lambda r:-r[2])
    print(nm, '被抬 alpha 里"近黑"像素最多的帧:')
    for r in rows[:6]: print('  帧%3d 抬升%5d 其中近黑%5d' % r)
    print('  最少:', rows[-3:])
