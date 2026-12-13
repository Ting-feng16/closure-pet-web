import numpy as np, os
from PIL import Image, ImageSequence
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
im = Image.open(os.path.join(ROOT,'_orig_anim','base_walk.webp'))
for i, fr in enumerate(ImageSequence.Iterator(im)):
    if i not in (0, 10, 20, 40): continue
    a = np.asarray(fr.convert('RGBA'))
    reg = a[250:430, 30:150]
    al = reg[:,:,3]
    rgb = reg[:,:,:3]
    body = al > 8
    dark = body & (rgb.max(axis=2) < 45)
    print('帧%2d  该区域有内容%d 暗像素%d  暗像素alpha均值 %.0f  暗像素alpha分布: <=200 %.0f%%  201-234 %.0f%%  235-254 %.0f%%  255 %.0f%%' % (
        i, body.sum(), dark.sum(),
        al[dark].mean() if dark.sum() else 0,
        (al[dark]<=200).mean()*100 if dark.sum() else 0,
        (((al[dark]>200)&(al[dark]<235)).mean()*100) if dark.sum() else 0,
        (((al[dark]>=235)&(al[dark]<255)).mean()*100) if dark.sum() else 0,
        (al[dark]==255).mean()*100 if dark.sum() else 0))
