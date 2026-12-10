import numpy as np
from PIL import Image
import os, sys

def holes(alpha, thr=250):
    low = alpha < thr
    reach = np.zeros_like(low)
    reach[0, :] = low[0, :]; reach[-1, :] = low[-1, :]
    reach[:, 0] = low[:, 0]; reach[:, -1] = low[:, -1]
    for _ in range(2000):
        n = reach.copy()
        n[1:, :] |= reach[:-1, :]
        n[:-1, :] |= reach[1:, :]
        n[:, 1:] |= reach[:, :-1]
        n[:, :-1] |= reach[:, 1:]
        n &= low
        if (n == reach).all():
            break
        reach = n
    inner = low & ~reach
    return inner

target = 'assets/anim/base_walk.webp'
if len(sys.argv) > 1:
    target = sys.argv[1]
im = Image.open(target)
n = getattr(im, 'n_frames', 1)
worst = (0, -1, None, 0)
badframes = []
for i in range(n):
    im.seek(i)
    a = np.array(im.convert('RGBA').split()[3])
    inner = holes(a)
    cnt = int(inner.sum())
    if cnt > 0:
        ys, xs = np.where(inner)
        badframes.append((i, cnt, int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max()), int(a[inner].min())))
        if cnt > worst[0]:
            worst = (cnt, i, None, 0)
print(target, 'frames', n, 'frames_with_inner_holes', len(badframes))
for r in sorted(badframes, key=lambda t: -t[1])[:12]:
    print('  f%-4d area=%-5d bbox=(%d,%d)-(%d,%d) minAlpha=%d' % r)