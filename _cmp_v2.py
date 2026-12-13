import os
from PIL import Image
import numpy as np

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'

def frame(path, idx=0):
    im = Image.open(path)
    im.seek(idx)
    return np.asarray(im.convert('RGBA'))

o = frame(os.path.join(root, '_orig_anim', 'base_idle.webp'))
v1 = frame(os.path.join(root, 'assets', 'anim', 'base_idle.webp'))
v2 = frame(os.path.join(root, 'assets', 'anim_solid2', 'base_idle.webp'))

rows = []
for bgv in (30, 210):
    tiles = []
    for arr in (o, v1, v2):
        im = Image.fromarray(arr, 'RGBA')
        bg = Image.new('RGBA', im.size, (bgv, bgv, bgv, 255))
        bg.alpha_composite(im)
        tiles.append(bg.convert('RGB'))
    rows.append(tiles)

box = (10, 30, 420, 500)
cw, ch = box[2] - box[0], box[3] - box[1]
S = 3
W = 3 * cw * S + 2 * 16
H = 2 * ch * S + 16
cv = Image.new('RGB', (W, H), (255, 0, 0))
y = 0
for tiles in rows:
    x = 0
    for t in tiles:
        cv.paste(t.crop(box).resize((cw * S, ch * S), Image.NEAREST), (x, y))
        x += cw * S + 16
    y += ch * S + 16
out = os.path.join(root, '_alpha_test', 'v2_cmp.png')
cv.save(out)
print('saved', out, cv.size)

for tag, arr in (('orig', o), ('v1', v1), ('v2', v2)):
    al = arr[:, :, 3].astype(np.float32)
    rgb = arr[:, :, :3].astype(np.float32)
    body = al > 8
    for bgv in (210,):
        comp = rgb * (al[..., None] / 255) + bgv * (1 - al[..., None] / 255)
        print(tag, 'bg%d lum %.1f' % (bgv, comp.mean(axis=2)[body].mean()))
    dark = body & (rgb.max(axis=2) < 80)
    print('   dark mean %.1f  count %d' % (rgb[dark].mean(), dark.sum()))