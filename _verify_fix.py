import numpy as np
from PIL import Image
import os, sys

src = sys.argv[1]
dst = sys.argv[2]
idx = [int(x) for x in sys.argv[3].split(',')]

a = Image.open(src)
b = Image.open(dst)
print('frames', a.n_frames, b.n_frames)
a.seek(0); b.seek(0)
print('duration src', a.info.get('duration'), 'dst', b.info.get('duration'))

tiles = []
for i in idx:
    a.seek(i); b.seek(i)
    for im in [a, b]:
        fr = im.convert('RGBA')
        bg = Image.new('RGB', fr.size, (18, 12, 34))
        bg.paste(fr, (0, 0), fr)
        tiles.append(bg.crop((150, 60, 300, 220)).resize((225, 240), Image.NEAREST))

big = Image.new('RGB', (225 * len(tiles), 240))
for k, t in enumerate(tiles):
    big.paste(t, (k * 225, 0))
big.save('diag-batch.png')
print('ok')