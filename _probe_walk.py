import numpy as np, os
from PIL import Image, ImageSequence

p = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\anim\base_walk.webp'
im = Image.open(p)
frames = []
for i, fr in enumerate(ImageSequence.Iterator(im)):
    frames.append(np.asarray(fr.convert('RGB'), dtype=np.float32))
    if i >= 239:
        break
frames = np.stack(frames)
print('shape', frames.shape)

f0 = frames[0]
for lag in (20, 40, 60, 80, 100, 120, 160, 180, 200, 240):
    if lag >= len(frames):
        continue
    mse = float(np.mean((f0 - frames[lag]) ** 2))
    print(f'lag {lag:3d}  MSE {mse:8.2f}')

# 相邻帧差，找突变（动作起点）
d = np.mean(np.abs(np.diff(frames, axis=0)), axis=(1, 2, 3))
top = np.argsort(d)[-8:]
print('变化最大的帧间隔:', sorted(top.tolist()))