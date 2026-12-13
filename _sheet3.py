import os, glob
from PIL import Image, ImageDraw
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_video\live'
files = sorted(glob.glob(os.path.join(ROOT,'l_*.png')))
cols=8; tw=150
im0=Image.open(files[0]); th=int(im0.height*tw/im0.width)
sh=Image.new('RGB',(cols*tw, ((len(files)+cols-1)//cols)*(th+14)),(30,30,34)); dr=ImageDraw.Draw(sh)
for i,f in enumerate(files):
    im=Image.open(f).convert('RGB').resize((tw,th), Image.LANCZOS)
    x=(i%cols)*tw; y=(i//cols)*(th+14)
    sh.paste(im,(x,y+14)); dr.text((x+2,y+1), str(i), fill=(255,230,90))
sh.save(os.path.join(os.path.dirname(ROOT),'live_sheet.png'))
print(sh.size, len(files), im0.size)
