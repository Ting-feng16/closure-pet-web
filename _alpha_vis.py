from PIL import Image

im = Image.open('assets/anim/base_walk.webp')
picks = [0, 30, 60, 90, 120, 150, 180, 210]
tiles = []
for i in picks:
    im.seek(i)
    fr = im.convert('RGBA')
    a = fr.split()[3]
    t = a.crop((150, 70, 290, 200)).resize((280, 260), Image.NEAREST)
    tiles.append(t)

big = Image.new('L', (280 * 4, 260 * 2), 0)
for k, t in enumerate(tiles):
    big.paste(t, ((k % 4) * 280, (k // 4) * 260))
big.save('diag-alpha.png')
print('ok')