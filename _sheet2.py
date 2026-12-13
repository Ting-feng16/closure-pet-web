import os
from PIL import Image, ImageSequence, ImageDraw
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
OUT = os.path.join(ROOT,'_alpha_test')
BG=(220,214,236)
def sheet(path, name, cols=10, tw=118):
    im = Image.open(path)
    frames=[]
    for fr in ImageSequence.Iterator(im):
        c = Image.new('RGB', fr.size, BG); f=fr.convert('RGBA'); c.paste(f,(0,0),f)
        frames.append(c)
    th = int(frames[0].height*tw/frames[0].width)
    rows = (len(frames)+cols-1)//cols
    sh = Image.new('RGB',(cols*tw, rows*(th+13)),(40,40,44)); dr=ImageDraw.Draw(sh)
    for i,f in enumerate(frames):
        x=(i%cols)*tw; y=(i//cols)*(th+13)
        sh.paste(f.resize((tw,th), Image.LANCZOS),(x,y+13)); dr.text((x+2,y+1),str(i),fill=(255,230,90))
    sh.save(os.path.join(OUT,name)); print(name, sh.size, len(frames))
sheet(os.path.join(ROOT,'assets','anim','base_walk.webp'),'walk_new.png')
