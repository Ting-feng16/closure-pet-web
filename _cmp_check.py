from PIL import Image
import json, numpy as np, os

meta = json.load(open('cmp/meta.json', encoding='utf-8'))
rows = []
for m in meta:
    b = m['b']
    p = 'cmp/s%03d.jpg' % m['i']
    if not os.path.exists(p):
        continue
    im = Image.open(p).convert('RGB')
    W, H = im.size
    sx = W / 1536.0
    sy = H / 864.0
    x0 = max(0, int(b['x'] * sx)); y0 = max(0, int(b['y'] * sy))
    x1 = min(W, int((b['x'] + b['width']) * sx)); y1 = min(H, int((b['y'] + b['height']) * sy))
    if x1 - x0 < 60 or y1 - y0 < 60:
        continue
    roi = im.crop((x0, y0, x1, y1))
    w, h = roi.size
    a = np.asarray(roi.crop((int(w*0.28), int(h*0.14), int(w*0.62), int(h*0.40))), dtype=np.float32)
    rows.append((m['i'], float(a.mean()), b['x'], b['y']))

vals = np.array([r[1] for r in rows])
med = float(np.median(vals))
print('n', len(rows), 'median', round(med, 1), 'min', round(float(vals.min()), 1), 'max', round(float(vals.max()), 1))
for r in sorted(rows, key=lambda t: t[1])[:6]:
    print(' dark frame', r[0], 'face', round(r[1], 1), 'pos', r[2], r[3])