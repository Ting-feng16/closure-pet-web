import numpy as np, os
from PIL import Image
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
OLD = os.path.join(ROOT,'_orig_anim'); NEW = os.path.join(ROOT,'assets','anim'); OUT = os.path.join(ROOT,'_alpha_test')
BG=(14,14,16)
def comp(p, idx):
    im=Image.open(p); im.seek(min(idx, getattr(im,'n_frames',1)-1))
    fr=im.convert('RGBA'); c=Image.new('RGB',fr.size,BG); c.paste(fr,(0,0),fr); return c
def side(name, idx, box, sc, gap=12):
    a=comp(os.path.join(OLD,name),idx).crop(box); b=comp(os.path.join(NEW,name),idx).crop(box)
    a=a.resize(((box[2]-box[0])*sc,(box[3]-box[1])*sc), Image.LANCZOS); b=b.resize(a.size, Image.LANCZOS)
    c=Image.new('RGB',(a.width*2+gap,a.height),(34,34,38)); c.paste(a,(0,0)); c.paste(b,(a.width+gap,0)); return c
side('base_idle.webp',0,(160,95,300,225),4).save(os.path.join(OUT,'cmp_face.png'))
side('base_idle.webp',0,(90,60,370,420),2).save(os.path.join(OUT,'cmp_dark.png'))
side('base_walk.webp',20,(90,60,370,420),2).save(os.path.join(OUT,'cmp_walk.png'))
for f in ('cmp_face.png','cmp_dark.png','cmp_walk.png'):
    print(f, Image.open(os.path.join(OUT,f)).size)
