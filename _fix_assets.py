import os, sys
import numpy as np
from PIL import Image, ImageSequence

SRC = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\anim'
OUT = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\anim_new'
os.makedirs(OUT, exist_ok=True)

# 文件 -> 需要保留的帧数（None 表示全部保留）
PLAN = {
    'base_idle.webp': 120,   # 实测 120 帧一循环
    'base_walk.webp': 80,    # 实测 80 帧一循环
    'base_sit.webp': None,
    'base_sleep.webp': None,
    'base_tap.webp': None,
}

def fix_alpha(arr):
    """arr: (h,w,4) uint8 -> 去半透明 + 去黑边"""
    rgb = arr[:, :, :3].astype(np.float32)
    a = arr[:, :, 3].astype(np.float32)

    # 1) 近乎全透明的噪点直接清掉
    kill = a < 12
    # 2) 半透明边缘：按 alpha 反预乘，把被黑底压暗的颜色还原回来
    k = np.where(a > 1, 255.0 / np.maximum(a, 1), 1.0)
    k = np.clip(k, 1.0, 2.2)
    rgb2 = np.clip(rgb * k[:, :, None], 0, 255)
    # 3) 主体（>=235）的不透明拉满，解决整体发灰半透明
    a2 = np.where(a >= 235, 255.0, a)
    a2 = np.where(kill, 0.0, a2)
    # 清掉的像素颜色也归零，避免边缘残留黑
    rgb2 = np.where(kill[:, :, None], 0, rgb2)
    return np.dstack([rgb2, a2]).astype(np.uint8)

for name, keep in PLAN.items():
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
    outp = os.path.join(OUT, name)
    frames[0].save(
        outp, save_all=True, append_images=frames[1:],
        duration=33, loop=0, quality=95, method=6,
    )
    old = os.path.getsize(p) / 1048576
    new = os.path.getsize(outp) / 1048576
    print(f'{name:18s} {total:4d} -> {len(frames):4d} 帧  {old:.1f}MB -> {new:.1f}MB')