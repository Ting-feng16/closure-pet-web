import os
from PIL import Image
import numpy as np

root = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb'

for name in ('base_walk', 'base_idle'):
    new = Image.open(os.path.join(root, 'assets', 'anim', name + '.webp'))
    n = new.n_frames
    stats = []
    for i in range(n):
        new.seek(i)
        a = np.asarray(new.convert('RGBA'))
        rgb = a[:, :, :3].astype(np.int16)
        al = a[:, :, 3]
        body = al > 200
        dark = body & (rgb.max(axis=2) < 80)
        if dark.sum() < 100:
            stats.append((i, 0, 0, 0))
            continue
        vals = rgb[dark].mean(axis=1)
        stats.append((i, int(dark.sum()), round(float(vals.std()), 1), round(float(vals.mean()), 1)))
    arr = np.array([s[2] for s in stats], dtype=float)
    med = np.median(arr)
    print('==', name, 'frames', n, 'std median', round(float(med), 1))
    bad = [s for s in stats if s[2] < med * 0.45]
    print('   low-variance frames:', bad[:12], 'count', len(bad))
    worst = sorted(stats, key=lambda s: s[2])[:6]
    print('   worst:', worst)