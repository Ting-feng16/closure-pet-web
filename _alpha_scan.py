from PIL import Image
import os

ROI = (172, 96, 258, 178)
d = 'assets/anim'
print('segment                  frames  minAlpha  maxLowPct  worstFrame')
for fn in sorted(os.listdir(d)):
    if not fn.endswith('.webp'):
        continue
    im = Image.open(os.path.join(d, fn))
    n = getattr(im, 'n_frames', 1)
    worst = (0, -1, 255)
    for i in range(n):
        im.seek(i)
        a = im.convert('RGBA').split()[3].crop(ROI)
        lo = sum(1 for p in a.getdata() if p < 250)
        pct = 100.0 * lo / (a.width * a.height)
        mn = min(a.getdata())
        if pct > worst[0]:
            worst = (pct, i, mn)
    print('%-24s %5d  %7d  %8.2f%%  f%d' % (fn, n, worst[2], worst[0], worst[1]))