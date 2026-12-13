from PIL import Image
p = r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_alpha_test\test_orig.png'
im = Image.open(p)
im.crop((920, 640, 1180, 864)).resize((520, 448), Image.LANCZOS).save(r'C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\_alpha_test\crop_orig.png')
print('ok')
