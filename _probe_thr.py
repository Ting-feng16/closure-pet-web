import numpy as np, os
from PIL import Image
from scipy import ndimage as ndi
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
OUT = os.path.join(ROOT,'_alpha_test')
K3 = np.ones((3,3), bool)
def solidify(arr, thr):
    rgb = arr[:,:,:3].astype(np.float32); a = arr[:,:,3].astype(np.float32)
    solid = a > thr
    filled = ndi.binary_fill_holes(solid)
    inner = ndi.binary_erosion(filled, K3)
    ring = filled & ~inner
    out_a = np.where(filled, 255.0, 0.0)
    out_a = np.where(ring, np.maximum(a, 160.0), out_a)
    return np.dstack([np.where(filled[:,:,None], rgb, 0), out_a]).clip(0,255).astype(np.uint8)
def comp(arr, bg=(235,230,245)):
    im = Image.fromarray(arr,'RGBA'); c = Image.new('RGB', im.size, bg); c.paste(im,(0,0),im); return c
im = Image.open(os.path.join(ROOT,'_orig_anim','base_walk.webp')); im.seek(20)
arr = np.asarray(im.convert('RGBA')).copy()
# 统计低 alpha 毛边
al = arr[:,:,3]
print('alpha 8-63 的像素:', ((al>8)&(al<64)).sum(), ' 其中 RGB<40 占比 %.1f%%' % ((arr[:,:,:3][(al>8)&(al<64)].max(axis=1)<40).mean()*100))
box=(240,180,400,400); sc=3
imgs=[comp(arr)]
for t in (8, 64, 110):
    imgs.append(comp(solidify(arr, t)))
crops=[i.crop(box).resize(((box[2]-box[0])*sc,(box[3]-box[1])*sc), Image.LANCZOS) for i in imgs]
W=sum(c.width for c in crops)+12*3
out=Image.new('RGB',(W,crops[0].height),(34,34,38))
x=0
for c in crops:
    out.paste(c,(x,0)); x+=c.width+12
out.save(os.path.join(OUT,'thr_cmp.png'))
print('saved 原图 | thr8 | thr64 | thr110')
