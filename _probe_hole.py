import os
from PIL import Image
import numpy as np

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
im = Image.open(os.path.join(root, 'assets', 'anim', 'base_idle.webp'))
im.seek(0)
a = np.asarray(im.convert('RGBA'))
rgb = a[:, :, :3].astype(np.int16)
al = a[:, :, 3]

box = (70, 330, 230, 450)  # x0,y0,x1,y1
sub_rgb = rgb[box[1]:box[3], box[0]:box[2]]
sub_al = al[box[1]:box[3], box[0]:box[2]]
print('min rgb per px (alpha>200):')
m = sub_al > 200
print('  count', m.sum(), 'min', sub_rgb.max(axis=2)[m].min(), 'mean', round(float(sub_rgb.max(axis=2)[m].mean()), 1))
# darkest run
v = sub_rgb.max(axis=2)
ys, xs = np.where((v < 25) & m)
print('  very dark (<25):', len(ys))
if len(ys):
    print('  bbox in abs coords', xs.min() + box[0], ys.min() + box[1], xs.max() + box[0], ys.max() + box[1])

im2 = Image.fromarray(a, 'RGBA')
bg = Image.new('RGBA', im2.size, (225, 225, 225, 255))
bg.alpha_composite(im2)
crop = bg.convert('RGB').crop(box)
crop.resize((crop.width * 7, crop.height * 7), Image.NEAREST).save(
    os.path.join(root, '_alpha_test', 'hole_zoom.png'))
print('saved hole_zoom')