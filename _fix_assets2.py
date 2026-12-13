import os, sys
import numpy as np
from PIL import Image, ImageSequence

SRC = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\anim'
OUT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\anim_new'
os.makedirs(OUT, exist_ok=True)

PLAN = {
    'base_walk.webp': 80,
    'base_sit.webp': None,
    'base_sleep.webp': None,
    'base_tap.webp': None,
}

def fix_alpha(arr):
    rgb = arr[:, :, :3].astype(np.float32)
    a = arr[:, :, 3].astype(np.float32)
    kill = a < 12
    k = np.where(a > 1, 255.0 / np.maximum(a, 1), 1.0)
    k = np.clip(k, 1.0, 2.2)
    rgb2 = np.clip(rgb * k[:, :, None], 0, 255)
    a2 = np.where(a >= 235, 255.0, a)
    a2 = np.where(kill, 0.0, a2)
    rgb2 = np.where(kill[:, :, None], 0, rgb2)
    return np.dstack([rgb2, a2]).astype(np.uint8)

for name, keep in PLAN.items():
    outp = os.path.join(OUT, name)
    if os.path.exists(outp) and os.path.getsize(outp) > 1024:
        print('skip', name, flush=True)
        continue
    p = os.path.join(SRC, name)
    im = Image.open(p)
    total = getattr(im, 'n_frames', 1)
    limit = keep if keep and keep <= total else total
    frames = []
    for i, fr in enumerate(ImageSequence.Iterator(im)):
        if i >= limit:
            break
        arr = np.asarray(fr.convert('RGBA'))
        frames.append(Image.fromarray(fix_alpha(arr), 'RGBA'))
    frames[0].save(outp, save_all=True, append_images=frames[1:],
                   duration=33, loop=0, quality=95, method=4)
    old = os.path.getsize(p) / 1048576
    new = os.path.getsize(outp) / 1048576
    print(f'{name:18s} {total:4d} -> {len(frames):4d}  {old:.1f}MB -> {new:.1f}MB', flush=True)
print('DONE', flush=True)