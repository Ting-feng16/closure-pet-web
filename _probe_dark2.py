import numpy as np, os
from PIL import Image, ImageSequence
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
res=[]
im = Image.open(os.path.join(ROOT,'_orig_anim','base_walk.webp'))
for i, fr in enumerate(ImageSequence.Iterator(im)):
    if i>=80: break
    a = np.asarray(fr.convert('RGBA'))
    al = a[:,:,3]
    rgb = a[:,:,:3].astype(np.float32)
    body = al>8
    dark = body & (rgb.max(axis=2)<45)
    semi_dark = dark & (al<235)
    res.append((i, int(dark.sum()), int(semi_dark.sum()), round(float(al[dark].mean()) if dark.sum() else 0,1)))
res.sort(key=lambda r:-r[1])
print('帧 暗像素 其中半透明 暗区平均alpha')
for r in res[:10]: print(r)
print('---')
low=[r for r in res if r[1]<sorted(x[1] for x in res)[len(res)//4]]
print('暗面积最小的 4 帧:', low[:4])
