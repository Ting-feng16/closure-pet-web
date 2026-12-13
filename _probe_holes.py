import numpy as np, os
from PIL import Image
from collections import deque

ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
OLD = os.path.join(ROOT, 'assets', 'anim')
OUT = os.path.join(ROOT, '_alpha_test')


def load(path, idx):
    im = Image.open(path)
    im.seek(min(idx, getattr(im, 'n_frames', 1) - 1))
    return np.asarray(im.convert('RGBA')).copy()


def outside_mask(alpha, thr=8):
    """从画布四边向内 flood，标记真正的背景"""
    h, w = alpha.shape
    passable = alpha <= thr
    seen = np.zeros((h, w), bool)
    dq = deque()
    for x in range(w):
        for y in (0, h - 1):
            if passable[y, x] and not seen[y, x]:
                seen[y, x] = True; dq.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if passable[y, x] and not seen[y, x]:
                seen[y, x] = True; dq.append((y, x))
    while dq:
        y, x = dq.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and passable[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True; dq.append((ny, nx))
    return seen


for name, idx in (('base_idle.webp', 0), ('base_idle.webp', 60), ('base_walk.webp', 20), ('base_sit.webp', 40)):
    a = load(os.path.join(OLD, name), idx)
    al = a[:, :, 3].astype(int)
    total = al.size
    bg = outside_mask(al)
    subject = ~bg
    hole = subject & (al < 235)
    print(f'{name} #{idx}')
    print(f'  画布 {total}  背景 {bg.sum()}  主体 {subject.sum()}  主体内 alpha<235 的像素 {hole.sum()}')
    if hole.sum():
        ys, xs = np.where(hole)
        print(f'   洞的范围 x[{xs.min()}-{xs.max()}] y[{ys.min()}-{ys.max()}]')
        # 洞内 alpha 分布
        vals = al[hole]
        print(f'   洞内 alpha: 0 占 {(vals==0).mean()*100:.1f}%  <60 占 {(vals<60).mean()*100:.1f}%  中位 {np.median(vals):.0f}')
        # 洞内 RGB 亮度
        rgb = a[:, :, :3][hole]
        print(f'   洞内 RGB 均值 {rgb.mean():.1f}')
    print(f'  主体内 alpha 分布: 255 占 {(al[subject]>=250).mean()*100:.1f}%  235-249 占 {((al[subject]>=235)&(al[subject]<250)).mean()*100:.1f}%')
    if idx == 0:
        vis = a[:, :, :3].copy()
        vis[hole] = [255, 0, 80]
        Image.fromarray(vis).save(os.path.join(OUT, f'holes_{name.split(".")[0]}.png'))