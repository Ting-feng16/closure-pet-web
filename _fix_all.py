import os, shutil, time, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _fix_alpha import fix_file

d = 'assets/anim'
bak = 'assets/anim_orig'
os.makedirs(bak, exist_ok=True)
files = sorted(f for f in os.listdir(d) if f.endswith('.webp'))
print('total', len(files), flush=True)
t00 = time.time()
for f in files:
    src = os.path.join(d, f)
    b = os.path.join(bak, f)
    if not os.path.exists(b):
        shutil.copy2(src, b)
    tmp = os.path.join(d, f[:-5] + '.fixed.webp')
    t0 = time.time()
    n, total = fix_file(b, tmp, 95)
    os.replace(tmp, src)
    print('%-20s f=%-4d fixed=%-7d %5.1fs  %5.1fMB -> %5.1fMB' % (
        f, n, total, time.time() - t0,
        os.path.getsize(b) / 1048576.0, os.path.getsize(src) / 1048576.0), flush=True)
print('ALL DONE %.1fs' % (time.time() - t00), flush=True)