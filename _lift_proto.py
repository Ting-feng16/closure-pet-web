import os
from PIL import Image
import numpy as np

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'

n = Image.open(os.path.join(root, 'assets', 'anim', 'base_idle.webp'))
n.seek(0)
a = np.asarray(n.convert('RGBA')).astype(np.float32)
rgb = a[:, :, :3]
al = a[:, :, 3]


def lift(arr, gamma, thr):
    out = arr.copy()
    m = arr < thr
    out[m] = 255.0 * np.power(arr[m] / 255.0, gamma)
    return out


v1 = lift(rgb, 0.82, 90)
v2 = lift(rgb, 0.70, 110)

tiles = []
for tag, r in (('now', rgb), ('g0.82', v1), ('g0.70', v2)):
    for bgv in (150, 235):
        arr = np.dstack([r, al]).astype(np.uint8)
        im = Image.fromarray(arr, 'RGBA')
        bg = Image.new('RGBA', im.size, (bgv, bgv, bgv, 255))
        bg.alpha_composite(im)
        tiles.append((tag, bgv, bg.convert('RGB')))

box = (10, 170, 210, 470)
cw, ch = box[2] - box[0], box[3] - box[1]
S = 4
cols = 3
W = cols * cw * S + (cols - 1) * 14
H = 2 * ch * S + 14
cv = Image.new('RGB', (W, H), (255, 255, 255))
order = ['now', 'g0.82', 'g0.70']
for i, (tag, bgv, img) in enumerate(tiles):
    r_i = 1 if bgv == 235 else 0
    c_i = order.index(tag)
    cv.paste(img.crop(box).resize((cw * S, ch * S), Image.NEAREST),
             (c_i * (cw * S + 14), r_i * (ch * S + 14)))
out = os.path.join(root, '_alpha_test', 'lift_cmp.png')
cv.save(out)
print('saved', out, cv.size)

# quantify
for tag, r in (('now', rgb), ('g0.82', v1), ('g0.70', v2)):
    arr = np.dstack([r, al])
    body = al > 8
    comp = r * (al[..., None] / 255) + 150 * (1 - al[..., None] / 255)
    print(tag, 'mean lum on gray150 %.2f' % comp.mean(axis=2)[body].mean())