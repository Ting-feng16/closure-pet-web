import os
from PIL import Image
import numpy as np
from scipy import ndimage

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'


def edge_fix(a):
    rgb = a[:, :, :3]
    al = a[:, :, 3].astype(np.int16)
    a2 = np.where(al < 110, 0, al).astype(np.uint8)
    solid = a2 >= 200
    ind = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    near_rgb = rgb[ind[0], ind[1]]
    mx = ndimage.maximum_filter(a2, size=3)
    fill = (a2 == 0) & (mx > 0) & (al >= 40)
    a2 = a2.copy()
    a2[fill] = mx[fill]
    out = np.dstack([rgb, a2])
    out[fill, 0] = near_rgb[fill, 0]
    out[fill, 1] = near_rgb[fill, 1]
    out[fill, 2] = near_rgb[fill, 2]
    out[fill, 3] = a2[fill]
    return out.astype(np.uint8)


o = Image.open(os.path.join(root, '_orig_anim', 'base_idle.webp'))
o.seek(0)
orig = np.asarray(o.convert('RGBA'))
n = Image.open(os.path.join(root, 'assets', 'anim', 'base_idle.webp'))
n.seek(0)
solid = np.asarray(n.convert('RGBA'))
fixed = edge_fix(orig)

rows = []
for bgv, tag in ((25, 'dark25'), (235, 'light235')):
    tiles = []
    for name, arr in (('orig', orig), ('solid', solid), ('edgefix', fixed)):
        im = Image.fromarray(arr, 'RGBA')
        bg = Image.new('RGBA', im.size, (bgv, bgv, bgv, 255))
        bg.alpha_composite(im)
        tiles.append(bg.convert('RGB'))
    rows.append((tag, tiles))

# face+cloak crop
box = (60, 20, 380, 400)
cw, ch = box[2] - box[0], box[3] - box[1]
S = 3
W = 3 * cw * S + 2 * 16
H = 2 * ch * S + 24
cv = Image.new('RGB', (W, H), (255, 0, 0))
y = 0
for tag, tiles in rows:
    x = 0
    for t in tiles:
        cv.paste(t.crop(box).resize((cw * S, ch * S), Image.NEAREST), (x, y))
        x += cw * S + 16
    y += ch * S + 24
out = os.path.join(root, '_alpha_test', 'edgefix_dark.png')
cv.save(out)
print('saved', out, cv.size)