import os
from PIL import Image
import numpy as np

p = os.path.join(os.environ['TEMP'], 'user_shot.png')
src = None
for cand in (p, os.path.expanduser(r'~\Downloads\屏幕截图 2026-12-12 175619.png')):
    if os.path.exists(cand):
        src = cand
        break
print('src', src)
im = Image.open(src).convert('RGB')
print(im.size)
box = (125, 330, 230, 425)
crop = im.crop(box)
crop.resize((crop.width * 7, crop.height * 7), Image.NEAREST).save(
    r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_alpha_test\user_zoom.png')

a = np.asarray(im)
sub = a[box[1]:box[3], box[0]:box[2]].astype(np.int16)
v = sub.max(axis=2)
print('darkest px value', v.min(), 'count <25', int((v < 25).sum()), 'count <45', int((v < 45).sum()))
print('bg sample', a[300, 60], a[200, 430])