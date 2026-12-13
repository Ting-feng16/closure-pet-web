import sys, collections
from PIL import Image, ImageSequence

path = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\base_idle.webp'
im = Image.open(path)
print('format', im.format, 'size', im.size, 'mode', im.mode, 'n_frames', getattr(im, 'n_frames', 1))

frames = []
for i, fr in enumerate(ImageSequence.Iterator(im)):
    frames.append(fr.convert('RGBA').copy())
    if i >= 2:
        break

for idx, f in enumerate(frames):
    px = f.load()
    w, h = f.size
    alphas = collections.Counter()
    semi_dark = 0
    semi_total = 0
    fully_transparent = 0
    total = w * h
    # 采样步长，全量太慢
    step = 2
    for y in range(0, h, step):
        for x in range(0, w, step):
            r, g, b, a = px[x, y]
            alphas[a // 16 * 16] += 1
            if 0 < a < 250:
                semi_total += 1
                if (r + g + b) / 3 < 60:
                    semi_dark += 1
            if a == 0:
                fully_transparent += 1
    print(f'--- frame {idx} ---')
    print('  完全透明像素占比 %.1f%%' % (fully_transparent / (total / step / step) * 100))
    print('  半透明像素数(采样)', semi_total, '其中偏暗', semi_dark,
          '(%.1f%%)' % (semi_dark / max(1, semi_total) * 100))
    print('  alpha 直方图前 6:', alphas.most_common(6))