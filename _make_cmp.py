import os
import numpy as np
from PIL import Image

ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
OLD = os.path.join(ROOT, 'assets', 'anim')
NEW = os.path.join(ROOT, 'assets', 'anim_new')
OUT = os.path.join(ROOT, '_alpha_test')
os.makedirs(OUT, exist_ok=True)
BG = (14, 14, 16)


def comp(path, idx=0, bg=BG, scale=1.0):
    im = Image.open(path)
    im.seek(min(idx, getattr(im, 'n_frames', 1) - 1))
    fr = im.convert('RGBA')
    if scale != 1.0:
        fr = fr.resize((int(fr.width * scale), int(fr.height * scale)), Image.LANCZOS)
    canvas = Image.new('RGB', fr.size, bg)
    canvas.paste(fr, (0, 0), fr)
    return canvas


def side(name, idx=0, box=None, scale=1.0, gap=16):
    a = comp(os.path.join(OLD, name), idx, scale=scale)
    b = comp(os.path.join(NEW, name), idx, scale=scale)
    if box:
        a = a.crop(box); b = b.crop(box)
    w = a.width + gap + b.width
    h = max(a.height, b.height)
    out = Image.new('RGB', (w, h), (30, 30, 34))
    out.paste(a, (0, 0))
    out.paste(b, (a.width + gap, 0))
    return out


# 1. 整体（缩小到 60% 并排）
side('base_idle.webp', 0, scale=0.62).save(os.path.join(OUT, 'cmp_dark.png'))
# 2. 脸部放大
face = (120, 60, 330, 270)
side('base_idle.webp', 0, box=face, scale=2.0).save(os.path.join(OUT, 'cmp_face.png'))
# 3. 走路单帧
side('base_walk.webp', 20, scale=0.62).save(os.path.join(OUT, 'cmp_walk.png'))
print('OK')
for f in ('cmp_dark.png', 'cmp_face.png', 'cmp_walk.png'):
    p = os.path.join(OUT, f)
    print(f, Image.open(p).size)