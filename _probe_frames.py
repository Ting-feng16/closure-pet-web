import os, glob
from PIL import Image
d = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\anim'
for p in sorted(glob.glob(os.path.join(d, '*.webp'))):
    im = Image.open(p)
    n = getattr(im, 'n_frames', 1)
    dur = im.info.get('duration')
    print(f'{os.path.basename(p):20s} {im.size[0]}x{im.size[1]}  frames={n:4d}  duration={dur}  {round(os.path.getsize(p)/1024/1024,1)}MB')