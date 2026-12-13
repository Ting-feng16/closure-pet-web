import os
from PIL import Image
import numpy as np
from scipy import ndimage

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
orig = Image.open(os.path.join(root, '_orig_anim', 'base_idle.webp'))
new = Image.open(os.path.join(root, 'assets', 'anim', 'base_idle.webp'))
print('sizes', orig.size, new.size, orig.n_frames, new.n_frames)


def grab(im, idx):
    im.seek(idx)
    return im.convert('RGBA').copy()


o = grab(orig, 0)
n = grab(new, 0)
ao = np.asarray(o)
an = np.asarray(n)

for name, a in (('ORIG', ao), ('NEW', an)):
    rgb = a[:, :, :3].astype(np.int16)
    al = a[:, :, 3]
    body = al > 200
    dark = body & (rgb.max(axis=2) < 75)
    lab, cnt = ndimage.label(dark)
    sizes = ndimage.sum(dark, lab, range(1, cnt + 1)) if cnt else [0]
    mx = int(max(sizes))
    idx = int(np.argmax(sizes)) + 1
    ys, xs = np.where(lab == idx)
    print(name, 'darkpx', int(dark.sum()), 'maxblob', mx,
          'bbox', (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())) if mx else None)
    # alpha histogram in that blob
    if mx:
        sub_a = al[ys, xs]
        print('   blob alpha mean %.0f min %d max %d' % (sub_a.mean(), sub_a.min(), sub_a.max()))
        sub_rgb = rgb[ys, xs]
        print('   blob rgb mean', sub_rgb.mean(axis=0).round(1))

# side by side crop, gray bg
box = (0, 180, 200, 460)
def prep(im):
    bg = Image.new('RGBA', im.size, (150, 150, 150, 255))
    bg.alpha_composite(im)
    return bg.convert('RGB').crop(box).resize(((box[2]-box[0])*4, (box[3]-box[1])*4), Image.NEAREST)

po = prep(o)
pn = prep(n)
cmp = Image.new('RGB', (po.width*2+20, po.height), (255, 255, 255))
cmp.paste(po, (0, 0))
cmp.paste(pn, (po.width+20, 0))
out = os.path.join(root, '_alpha_test', 'cloak_cmp.png')
cmp.save(out)
print('saved', out, cmp.size)