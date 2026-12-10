import sys
from PIL import Image

src, dst, idx = sys.argv[1], sys.argv[2], [int(x) for x in sys.argv[3].split(',')]
bgc = tuple(int(x) for x in sys.argv[4].split(',')) if len(sys.argv) > 4 else (18, 12, 34)

a = Image.open(src); b = Image.open(dst)
tiles = []
for i in idx:
    a.seek(i); b.seek(i)
    for im in [a, b]:
        fr = im.convert('RGBA')
        bg = Image.new('RGB', fr.size, bgc)
        bg.paste(fr, (0, 0), fr)
        w = 360
        h = round(fr.height * w / fr.width)
        tiles.append(bg.resize((w, h), Image.LANCZOS))

W = sum(t.width for t in tiles)
H = max(t.height for t in tiles)
big = Image.new('RGB', (W, H), (10, 8, 14))
x = 0
for t in tiles:
    big.paste(t, (x, 0)); x += t.width
big.save('diag-cmp2.png')
print('ok', big.size)