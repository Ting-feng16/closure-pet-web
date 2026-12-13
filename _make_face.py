import os
import numpy as np
from PIL import Image
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
OLD = os.path.join(ROOT, 'assets', 'anim'); NEW = os.path.join(ROOT, 'assets', 'anim_new')
OUT = os.path.join(ROOT, '_alpha_test'); BG = (14, 14, 16)
def comp(p, idx=0):
    im = Image.open(p); im.seek(min(idx, getattr(im,'n_frames',1)-1))
    fr = im.convert('RGBA'); c = Image.new('RGB', fr.size, BG); c.paste(fr,(0,0),fr); return c
a = comp(os.path.join(OLD,'base_idle.webp')); b = comp(os.path.join(NEW,'base_idle.webp'))
box = (100, 120, 330, 350)
a = a.crop(box).resize(((box[2]-box[0])*2,(box[3]-box[1])*2), Image.LANCZOS)
b = b.crop(box).resize(a.size, Image.LANCZOS)
out = Image.new('RGB',(a.width*2+14,a.height),(34,34,38)); out.paste(a,(0,0)); out.paste(b,(a.width+14,0))
out.save(os.path.join(OUT,'cmp_face.png')); print(out.size)
