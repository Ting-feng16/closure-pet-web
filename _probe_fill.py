import numpy as np, os
from PIL import Image
from scipy import ndimage as ndi
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
im = Image.open(os.path.join(ROOT,'_orig_anim','base_idle.webp')); im.seek(0)
a = np.asarray(im.convert('RGBA')).copy()
al = a[:,:,3]
solid = al > 8
filled = ndi.binary_fill_holes(solid)
newly = filled & ~solid
print('新填像素', newly.sum())
if newly.sum():
    rgb = a[:,:,:3][newly]
    print('  RGB 均值', rgb.mean(axis=0).round(1), ' 全黑比例 %.1f%%' % ((rgb.max(axis=1)==0).mean()*100))
    ys,xs = np.where(newly)
    print('  范围 x[%d-%d] y[%d-%d]' % (xs.min(),xs.max(),ys.min(),ys.max()))
# 大块半透明区域（可能是纱）
semi = (al>8)&(al<235)
dt = ndi.distance_transform_edt(semi)
lab, n = ndi.label(semi)
print('半透明连通域', n)
big = []
for i in range(1, n+1):
    m = lab==i
    if m.sum() < 200: continue
    r = dt[m].max()
    mean = a[:,:,:3][m].mean()
    big.append((int(m.sum()), round(float(r),1), round(float(mean),1), i))
big.sort(reverse=True)
for b in big[:10]:
    print('  区域 面积%6d 最大半径%4.1f 平均亮度%5.1f' % b[:3])
