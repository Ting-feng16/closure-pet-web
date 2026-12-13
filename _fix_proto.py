import sys
from PIL import Image

src = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\base_idle.webp'
out_dir = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_alpha_test'

import os
os.makedirs(out_dir, exist_ok=True)

im = Image.open(src)
im.seek(0)
f = im.convert('RGBA').copy()

px = f.load()
w, h = f.size

def fix(rgb, a):
    if a == 0:
        return (rgb[0], rgb[1], rgb[2], 0)
    # 去黑边：把被黑色 matte 压暗的半透明像素还原
    if a < 250:
        # 按 alpha 反预乘，还原真实颜色
        k = 255.0 / a
        nr = min(255, int(rgb[0] * k + 0.5))
        ng = min(255, int(rgb[1] * k + 0.5))
        nb = min(255, int(rgb[2] * k + 0.5))
        return (nr, ng, nb, a)
    return (rgb[0], rgb[1], rgb[2], a)

fixed = Image.new('RGBA', (w, h))
fp = fixed.load()
for y in range(h):
    for x in range(w):
        r, g, b, a = px[x, y]
        fp[x, y] = fix((r, g, b), a)

# 主体 alpha 240 -> 255（整体半透明问题）
r2, g2, b2, a2 = fixed.split()
a2 = a2.point(lambda v: 255 if v >= 235 else v)
fixed = Image.merge('RGBA', (r2, g2, b2, a2))

# 深色背景对比
bgcolor = (14, 14, 16, 255)
cmp_img = Image.new('RGBA', (w * 2 + 12, h), bgcolor)
bg1 = Image.new('RGBA', (w, h), bgcolor)
bg1.alpha_composite(f)
bg2 = Image.new('RGBA', (w, h), bgcolor)
bg2.alpha_composite(fixed)
cmp_img.paste(bg1, (0, 0))
cmp_img.paste(bg2, (w + 12, 0))
cmp_img.convert('RGB').save(os.path.join(out_dir, 'cmp_dark.png'))

# 放大脸部区域对比，方便看黑斑
crop_box = (int(w*0.22), int(h*0.14), int(w*0.62), int(h*0.52))
c1 = bg1.crop(crop_box).resize(((crop_box[2]-crop_box[0])*2, (crop_box[3]-crop_box[1])*2), Image.LANCZOS)
c2 = bg2.crop(crop_box).resize(((crop_box[2]-crop_box[0])*2, (crop_box[3]-crop_box[1])*2), Image.LANCZOS)
cw, chh = c1.size
face = Image.new('RGBA', (cw * 2 + 12, chh), bgcolor)
face.paste(c1, (0, 0))
face.paste(c2, (cw + 12, 0))
face.convert('RGB').save(os.path.join(out_dir, 'cmp_face.png'))

print('ok', os.path.join(out_dir, 'cmp_dark.png'))