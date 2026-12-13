import os
from PIL import Image
import numpy as np
from scipy import ndimage

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'


def edge_fix(a):
    """只清底部软边 + 1px 重新补硬边，内部羽化原样保留"""
    rgb = a[:, :, :3]
    al = a[:, :, 3].astype(np.int16)
    a2 = np.where(al < 110, 0, al).astype(np.uint8)

    # 最近的不透明像素颜色（用于补边着色）
    solid = a2 >= 200
    if solid.any():
        ind = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
        near_rgb = rgb[ind[0], ind[1]]
    else:
        near_rgb = rgb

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


o = Image.open(os.path.join(root, '_orig_anim', 'base_walk.webp'))
o.seek(0)
orig = np.asarray(o.convert('RGBA'))
n = Image.open(os.path.join(root, 'assets', 'anim', 'base_walk.webp'))
n.seek(0)
solid = np.asarray(n.convert('RGBA'))

fixed = edge_fix(orig)

BG = (150, 150, 150)
box = (10, 170, 210, 470)


def prep(arr):
    im = Image.fromarray(arr, 'RGBA')
    bg = Image.new('RGBA', im.size, BG + (255,))
    bg.alpha_composite(im)
    return bg.convert('RGB').crop(box).resize(((box[2]-box[0])*4, (box[3]-box[1])*4), Image.NEAREST)


imgs = [('orig', prep(orig)), ('new-solid', prep(solid)), ('edge-fix', prep(fixed))]
gap = 16
W = sum(i[1].width for i in imgs) + gap * (len(imgs) - 1)
H = imgs[0][1].height
cv = Image.new('RGB', (W, H), (255, 255, 255))
x = 0
for name, im in imgs:
    cv.paste(im, (x, 0))
    x += im.width + gap
out = os.path.join(root, '_alpha_test', 'edgefix_cmp.png')
cv.save(out)
print('saved', out, cv.size)

for name, arr in (('orig', orig), ('solid', solid), ('fixed', fixed)):
    al = arr[:, :, 3].astype(np.float32)
    rgb = arr[:, :, :3].astype(np.float32)
    body = al > 8
    comp = rgb * (al[..., None] / 255) + 235 * (1 - al[..., None] / 255)
    print(name, 'lum %.2f' % comp.mean(axis=2)[body].mean(),
          'semi %d' % int(((al > 8) & (al < 255)).sum()))