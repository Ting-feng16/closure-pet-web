from PIL import Image
import os

d = 'assets/anim'
bak = 'assets/anim_orig'
files = sorted(f for f in os.listdir(d) if f.endswith('.webp') and not f.endswith('.fixed.webp'))
rows = []
bad = []
for f in files:
    a = Image.open(os.path.join(bak, f))
    b = Image.open(os.path.join(d, f))
    na, nb = a.n_frames, b.n_frames
    if na != nb:
        bad.append((f, na, nb))
    i = na // 2
    a.seek(i); b.seek(i)
    pair = []
    for im in [a, b]:
        fr = im.convert('RGBA')
        bg = Image.new('RGB', fr.size, (16, 10, 30))
        bg.paste(fr, (0, 0), fr)
        w = 200
        h = round(fr.height * w / fr.width)
        pair.append(bg.resize((w, h), Image.LANCZOS))
    rows.append((f, na, nb, pair))

print('frame count mismatches:', bad if bad else 'none')
W = 400
H = max(p[1].height for r in rows for p in [r[3]])
cols = 3
lines = (len(rows) + cols - 1) // cols
big = Image.new('RGB', (W * cols, H * lines), (8, 6, 12))
for k, (f, na, nb, pair) in enumerate(rows):
    x = (k % cols) * W
    y = (k // cols) * H
    big.paste(pair[0], (x, y))
    big.paste(pair[1], (x + 200, y))
big.save('diag-all.png')
print('rows', len(rows), 'size', big.size)