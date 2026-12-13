import os, glob
from PIL import Image
ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_video'
files = sorted(glob.glob(os.path.join(ROOT,'f_*.jpg')))
print('frames', len(files))
cols, rows = 9, 8
tw = 150
im0 = Image.open(files[0]); th = int(im0.height * tw / im0.width)
sheet = Image.new('RGB', (cols*tw, rows*(th+14)), (20,20,22))
from PIL import ImageDraw
dr = ImageDraw.Draw(sheet)
for i, f in enumerate(files[:cols*rows]):
    im = Image.open(f).resize((tw, th), Image.LANCZOS)
    x = (i % cols) * tw; y = (i // cols) * (th + 14)
    sheet.paste(im, (x, y+14))
    dr.text((x+3, y+1), str(i), fill=(255,220,80))
sheet.save(os.path.join(ROOT,'sheet.png'))
print(sheet.size)
