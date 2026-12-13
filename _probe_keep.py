import numpy as np, os
from PIL import Image
from scipy import ndimage as ndi
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
OUT = os.path.join(ROOT,'_alpha_test')
im = Image.open(os.path.join(ROOT,'_orig_anim','base_idle.webp')); im.seek(0)
a = np.asarray(im.convert('RGBA')).copy()
al = a[:,:,3].astype(np.float32)
semi = (al>8)&(al<235)
dt = ndi.distance_transform_edt(semi)
lab, n = ndi.label(semi)
keep = np.zeros_like(semi)
stat = []
for i in range(1, n+1):
    m = lab==i
    if m.sum() < 60: continue
    r = float(dt[m].max()); mean = float(a[:,:,:3][m].mean())
    if r >= 2.5 and mean < 100:
        keep |= m
        stat.append((int(m.sum()), round(r,1), round(mean,1)))
stat.sort(reverse=True)
print('保留半透明的区域(近似披风纱):')
for s in stat[:8]: print('  面积%6d 半径%4.1f 亮度%5.1f' % s)
print('保留像素合计', keep.sum(), '/ 半透明', semi.sum())
vis = a[:,:,:3].copy()
vis[keep] = (vis[keep]*0.35 + np.array([0,255,120])*0.65).astype(np.uint8)
big = Image.fromarray(vis).resize((430*2, 505*2), Image.LANCZOS)
big.save(os.path.join(OUT,'keep_mask.png'))
print('saved')
