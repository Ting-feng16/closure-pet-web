from PIL import Image

im = Image.open('snap-s0.png').convert('RGBA')
print('size', im.size)
tiles = []
for c in [(16, 10, 30), (235, 235, 240)]:
    bg = Image.new('RGB', im.size, c)
    bg.paste(im, (0, 0), im)
    tiles.append(bg)
big = Image.new('RGB', (im.width * 2, im.height))
big.paste(tiles[0], (0, 0))
big.paste(tiles[1], (im.width, 0))
big = big.resize((big.width * 2, big.height * 2), Image.NEAREST)
big.save('diag-live.png')
print('ok')