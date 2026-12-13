import os, time
import numpy as np
from PIL import Image, ImageSequence
from scipy import ndimage as ndi

ROOT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'
SRC = os.path.join(ROOT, '_orig_anim')
OUT = os.path.join(ROOT, 'assets', 'anim_solid')
os.makedirs(OUT, exist_ok=True)

# 帧数上限（实测最小循环周期）
KEEP = {
    'base_idle.webp': 120,
    'base_walk.webp': 80,
    'base_sit.webp': None,
    'base_sleep.webp': None,
    'base_tap.webp': None,
}

K3 = np.ones((3, 3), bool)


def solidify(arr):
    """按不透明重建：主体内 alpha 一律 255，只留最外一圈做抗锯齿"""
    rgb = arr[:, :, :3].astype(np.float32)
    a = arr[:, :, 3].astype(np.float32)
    solid = a > 8
    filled = ndi.binary_fill_holes(solid)
    inner = ndi.binary_erosion(filled, K3)
    ring = filled & ~inner
    out_a = np.where(filled, 255.0, 0.0)
    out_a = np.where(ring, np.maximum(a, 160.0), out_a)
    out_rgb = np.where(filled[:, :, None], rgb, 0)
    return np.dstack([out_rgb, out_a]).clip(0, 255).astype(np.uint8)


t0 = time.time()
for name, keep in KEEP.items():
    p = os.path.join(SRC, name)
    im = Image.open(p)
    total = getattr(im, 'n_frames', 1)
    limit = keep if keep and keep <= total else total
    frames = []
    for i, fr in enumerate(ImageSequence.Iterator(im)):
        if i >= limit:
            break
        frames.append(Image.fromarray(solidify(np.asarray(fr.convert('RGBA'))), 'RGBA'))
    outp = os.path.join(OUT, name)
    frames[0].save(outp, save_all=True, append_images=frames[1:],
                   duration=33, loop=0, quality=95, method=4)
    print(f'{name:18s} {total:4d} -> {len(frames):4d}  '
          f'{os.path.getsize(p)/1048576:5.1f}MB -> {os.path.getsize(outp)/1048576:5.1f}MB  '
          f'{time.time()-t0:.0f}s', flush=True)
print('DONE', flush=True)