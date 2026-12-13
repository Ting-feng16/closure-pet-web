import numpy as np, os
from PIL import Image
from scipy import ndimage as ndi
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
OUT = os.path.join(ROOT,'_alpha_test')
def solidify(arr):
    rgb = arr[:,:,:3].astype(np.float32); a = arr[:,:,3].astype(np.float32)
    solid = a > 8
    filled = ndi.binary_fill_holes(solid)
    inner = ndi.binary_erosion(filled, np.ones((3,3), bool))
    ring = filled & ~inner
    out_a = np.where(filled, 255.0, 0.0)
    out_a = np.where(ring, np.maximum(a, 160.0), out_a)
    return np.dstack([np.where(filled[:,:,None], rgb, 0), out_a]).clip(0,255).astype(np.uint8)
def comp(arr, bg=(14,14,16)):
    im = Image.fromarray(arr,'RGBA'); c = Image.new('RGB', im.size, bg); c.paste(im,(0,0),im); return c
im = Image.open(os.path.join(ROOT,'assets','anim','base_idle.webp')); im.seek(0)
arr = np.asarray(im.convert('RGBA')).copy()
new = solidify(arr)
box=(160,95,300,225); sc=4
a=comp(arr).crop(box); b=comp(new).crop(box)
a=a.resize(((box[2]-box[0])*sc,(box[3]-box[1])*sc), Image.LANCZOS); b=b.resize(a.size, Image.LANCZOS)
c=Image.new('RGB',(a.width*2+12,a.height),(34,34,38)); c.paste(a,(0,0)); c.paste(b,(a.width+12,0))
c.save(os.path.join(OUT,'solid_face.png')); print(c.size)
