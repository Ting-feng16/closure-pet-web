import numpy as np
from PIL import Image
import os, sys, io, time

def holes(alpha, thr=250):
    low = alpha < thr
    reach = np.zeros_like(low)
    reach[0, :] = low[0, :]; reach[-1, :] = low[-1, :]
    reach[:, 0] = low[:, 0]; reach[:, -1] = low[:, -1]
    for _ in range(4000):
        n = reach.copy()
        n[1:, :] |= reach[:-1, :]
        n[:-1, :] |= reach[1:, :]
        n[:, 1:] |= reach[:, :-1]
        n[:, :-1] |= reach[:, 1:]
        n &= low
        if (n == reach).all():
            break
        reach = n
    return low & ~reach

def fix_file(src, dst, quality=90, amin=160, verbose=False):
    im = Image.open(src)
    n = getattr(im, 'n_frames', 1)
    frames, durs = [], []
    total = 0
    for i in range(n):
        im.seek(i)
        durs.append(im.info.get('duration', 41))
        fr = im.convert('RGBA')
        arr = np.array(fr)
        alpha = arr[:, :, 3]
        inner = holes(alpha) & (alpha >= amin)
        c = int(inner.sum())
        total += c
        if c:
            arr[inner, 3] = 255
            fr = Image.fromarray(arr, 'RGBA')
        frames.append(fr)
    frames[0].save(dst, save_all=True, append_images=frames[1:],
                   duration=durs, loop=0, quality=quality,
                   alpha_quality=100, method=4)
    return n, total

if __name__ == '__main__':
    src = sys.argv[1]
    dst = sys.argv[2]
    q = int(sys.argv[3]) if len(sys.argv) > 3 else 90
    t0 = time.time()
    n, total = fix_file(src, dst, q)
    print('%s frames=%d fixed=%d %.1fs  %.1fMB -> %.1fMB' % (
        os.path.basename(src), n, total, time.time() - t0,
        os.path.getsize(src) / 1048576.0, os.path.getsize(dst) / 1048576.0))