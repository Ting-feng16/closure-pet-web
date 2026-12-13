import numpy as np, os
from PIL import Image
from scipy import ndimage as ndi
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
OUT = os.path.join(ROOT,'_alpha_test')
K3 = np.ones((3,3), bool)

def build(arr, thr=64):
    rgb = arr[:,:,:3].astype(np.float32); a = arr[:,:,3].astype(np.float32)
    solid = a > thr
    filled = ndi.binary_fill_holes(solid)
    # 最近不透明像素的颜色，用来补洞，别留原图的 0,0,0
    _, (iy, ix) = ndi.distance_transform_edt(~solid, return_indices=True)
    rgb_near = rgb[iy, ix]
    inner = ndi.binary_erosion(filled, K3)
    ring = filled & ~inner
    out_a = np.where(filled, 255.0, 0.0)
    out_a = np.where(ring, np.maximum(a, 160.0), out_a)
    use_near = filled & ~solid
    out_rgb = np.where(use_near[:,:,None], rgb_near, rgb)
    out_rgb = np.where(filled[:,:,None], out_rgb, 0)
    return np.dstack([out_rgb, out_a]).clip(0,255).astype(np.uint8)

def comp(arr, bg):
    im = Image.fromarray(arr,'RGBA'); c = Image.new('RGB', im.size, bg); c.paste(im,(0,0),im); return c

for name, idx in (('base_walk.webp',20),('base_walk.webp',36),('base_idle.webp',0)):
    im = Image.open(os.path.join(ROOT,'_orig_anim',name)); im.seek(idx)
    arr = np.asarray(im.convert('RGBA')).copy()
    old = np.asarray(Image.open(os.path.join(ROOT,'assets','anim',name)) and Image.open(os.path.join(ROOT,'assets','anim',name)).seek(idx) or Image.open(os.path.join(ROOT,'assets','anim',name)))
    cur = Image.open(os.path.join(ROOT,'assets','anim',name)); cur.seek(idx)
    cur = np.asarray(cur.convert('RGBA')).copy()
    new = build(arr)
    for tag, bg in (('light',(220,214,236)),('dark',(14,14,16))):
        box=(200,150,400,430); sc=2
        imgs=[comp(arr,bg), comp(cur,bg), comp(new,bg)]
        cr=[i.crop(box).resize(((box[2]-box[0])*sc,(box[3]-box[1])*sc), Image.LANCZOS) for i in imgs]
        W=sum(c.width for c in cr)+24
        o=Image.new('RGB',(W,cr[0].height),(34,34,38)); x=0
        for c in cr: o.paste(c,(x,0)); x+=c.width+12
        o.save(os.path.join(OUT, f'v3_{name.split(".")[0]}_{idx}_{tag}.png'))
    print(name, idx, 'ok')
