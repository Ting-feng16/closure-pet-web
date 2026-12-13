import numpy as np, os
from PIL import Image, ImageSequence
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
for nm in ('base_idle.webp','base_walk.webp'):
    im = Image.open(os.path.join(ROOT,'_orig_anim',nm))
    rows = []
    for i, fr in enumerate(ImageSequence.Iterator(im)):
        a = np.asarray(fr.convert('RGBA'))
        if i >= 120: break
        al = a[:,:,3]; rgb = a[:,:,:3].astype(np.float32)
        body = al > 8
        dark = body & (rgb.max(axis=2) < 25)
        rows.append((i, int(dark.sum())))
    arr = np.array([r[1] for r in rows])
    print(nm, 'dark px min/med/max', arr.min(), int(np.median(arr)), arr.max())
    top = sorted(rows, key=lambda r: -r[1])[:8]
    print('  最多帧:', top)
    bot = sorted(rows, key=lambda r: r[1])[:4]
    print('  最少帧:', bot)
