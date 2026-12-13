import numpy as np, os, glob
from PIL import Image, ImageSequence

d = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\anim'
for p in sorted(glob.glob(os.path.join(d, '*.webp'))):
    im = Image.open(p)
    n = getattr(im, 'n_frames', 1)
    frames = []
    for i, fr in enumerate(ImageSequence.Iterator(im)):
        frames.append(np.asarray(fr.convert('RGB'), dtype=np.float32))
        if i >= min(n - 1, 300):
            break
    arr = np.stack(frames)
    f0 = arr[0]
    best = (1e9, 0)
    for lag in range(10, min(len(arr), 200)):
        mse = float(np.mean((f0 - arr[lag]) ** 2))
        if mse < best[0]:
            best = (mse, lag)
    print(f'{os.path.basename(p):22s} frames={n:4d}  最小循环周期={best[1]:3d}  MSE={best[0]:.1f}')