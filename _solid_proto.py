import numpy as np, os
from PIL import Image
from scipy import ndimage as ndi
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
SRC = os.path.join(ROOT,'assets','anim'); OUT = os.path.join(ROOT,'_alpha_test')

def solidify(arr):
    rgb = arr[:,:,:3].astype(np.float32)
    a = arr[:,:,3].astype(np.float32)
    solid = a > 8
    filled = ndi.binary_fill_holes(solid)
    inner = ndi.binary_erosion(filled, np.ones((3,3), bool))
    ring = filled & ~inner
    out_a = np.where(filled, 255.0, 0.0)
    out_a = np.where(ring, np.maximum(a, 160.0), out_a)
    out_rgb = np.where(filled[:,:,None], rgb, 0)
    return np.dstack([out_rgb, out_a]).clip(0,255).astype(np.uint8)

def comp(arr, bg=(14,14,16)):
    im = Image.fromarray(arr,'RGBA'); c = Image.new('RGB', im.size, bg); c.paste(im,(0,0),im); return c

for name, idx in (('base_idle.webp',0),('base_walk.webp',20),('base_sit.webp',40)):
    im = Image.open(os.path.join(SRC,name)); im.seek(idx)
    arr = np.asarray(im.convert('RGBA')).copy()
    new = solidify(arr)
    a = comp(arr).crop((100,80,360,400)); b = comp(new).crop((100,80,360,400))
    sc=2; a=a.resize((a.width*sc,a.height*sc), Image.LANCZOS); b=b.resize(a.size, Image.LANCZOS)
    c = Image.new('RGB',(a.width*2+14,a.height),(34,34,38)); c.paste(a,(0,0)); c.paste(b,(a.width+14,0))
    c.save(os.path.join(OUT, f'solid_{name.split(".")[0]}.png')); print(name,'ok')
