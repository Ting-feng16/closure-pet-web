from PIL import Image
p = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_alpha_test\full_now2.png'
im = Image.open(p)
im.crop((940, 660, 1140, 864)).resize((400, 408), Image.LANCZOS).save(r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_alpha_test\crop_pet.png')
print('ok')
