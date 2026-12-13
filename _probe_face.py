import numpy as np, os
from PIL import Image
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
im = Image.open(os.path.join(ROOT,'assets','anim','base_idle.webp'))
im.seek(0)
a = np.asarray(im.convert('RGBA')).copy()
face = a[110:210, 160:290]
al = face[:,:,3]
semi = (al>60)&(al<235)
print('脸部区域半透明像素', semi.sum(), '占比 %.1f%%' % (semi.mean()*100))
if semi.sum():
    print('  alpha 中位', np.median(al[semi]), ' RGB 均值', face[:,:,:3][semi].mean(axis=0).round(1))
full = al>=235
print('脸部不透明", full 像素 RGB 均值', face[:,:,:3][full].mean(axis=0).round(1))
print('脸部半透明 RGB 均值', face[:,:,:3][semi].mean(axis=0).round(1))
# 放大可视化
crop = a[100:230, 150:300]
rgb = crop[:,:,:3].copy()
m = (crop[:,:,3]>0)&(crop[:,:,3]<235)
vis = rgb.copy(); vis[m] = (vis[m]*0.25 + np.array([255,0,80])*0.75).astype(np.uint8)
big = Image.fromarray(vis).resize((150*4, 130*4), Image.NEAREST)
big.save(os.path.join(ROOT,'_alpha_test','holes_face.png'))
print('saved', big.size)
