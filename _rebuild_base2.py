import os, sys, time
import numpy as np
from PIL import Image, ImageSequence
from scipy import ndimage as ndi

ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
SRC = os.path.join(ROOT, '_orig_anim')
OUT = os.path.join(ROOT, 'assets', 'anim_solid2')
os.makedirs(OUT, exist_ok=True)

KEEP = {
    'base_idle.webp': 120,
    'base_walk.webp': 80,
    'base_sit.webp': None,
    'base_sleep.webp': None,
    'base_tap.webp': None,
}

K3 = np.ones((3, 3), bool)


def solidify(arr):
    rgb = arr[:, :, :3].astype(np.float32)
    a = arr[:, :, 3].astype(np.float32)
    solid = a > 8
    filled = ndi.binary_fill_holes(solid)
    inner = ndi.binary_erosion(filled, K3)
    ring = filled & ~inner
    out_a = np.where(filled, 255.0, 0.0)
    out_a = np.where(ring, np.maximum(a, 160.0), out_a)
    out_rgb = np.where(filled[:, :, None], rgb, 0)
    return out_rgb, out_a


def lift_dark(rgb, amt=18.0, knee=150.0):
    """暗部按权重加亮，亮部不动，保留描边层次"""
    v = rgb.max(axis=2)
    w = np.clip((knee - v) / knee, 0, 1)
    return np.clip(rgb + (amt * w)[:, :, None], 0, 255)


t0 = time.time()
only = sys.argv[1] if len(sys.argv) > 1 else None
for name, keep in KEEP.items():
    if only and name != only:
        continue
    p = os.path.join(SRC, name)
    im = Image.open(p)
    total = getattr(im, 'n_frames', 1)
    limit = keep if keep and keep <= total else total
    frames = []
    for i, fr in enumerate(ImageSequence.Iterator(im)):
        if i >= limit:
            break
        rgb, al = solidify(np.asarray(fr.convert('RGBA')))
        rgb2 = lift_dark(rgb)
        rgb2 = np.where(al[:, :, None] > 0, rgb2, 0)
        frames.append(Image.fromarray(np.dstack([rgb2, al]).clip(0, 255).astype(np.uint8), 'RGBA'))
    outp = os.path.join(OUT, name)
    frames[0].save(outp, save_all=True, append_images=frames[1:],
                   duration=33, loop=0, quality=95, method=4)
    print(f'{name:18s} {total:4d} -> {len(frames):4d}  '
          f'{os.path.getsize(p)/1048576:5.1f}MB -> {os.path.getsize(outp)/1048576:5.1f}MB  '
          f'{time.time()-t0:.0f}s', flush=True)
print('DONE', flush=True)