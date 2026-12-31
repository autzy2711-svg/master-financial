# ไอคอนแอป: ฿ แบบพิกเซลบนพื้นเดียวกับแอป
from PIL import Image, ImageDraw
B = ["....H.H....", ".HHHHHHHH..", ".HHHHHHHHH.", ".HH.H.H.HH.", ".HH.H.H.HH.", ".HHHHHHHH..", ".HHHHHHHHH.", ".HH.H.H.HH.", ".HH.H.H.HH.", ".HHHHHHHHH.", ".HHHHHHHH..", "....H.H...."]
for size in (180, 192, 512):
    im = Image.new('RGB', (size, size), '#0C1312'); d = ImageDraw.Draw(im)
    cell = size * 6 // 10 // 12; x0 = (size - cell * 11) // 2; y0 = (size - cell * 12) // 2
    for y, r in enumerate(B):
        for x, c in enumerate(r):
            if c == 'H': d.rectangle([x0 + x*cell, y0 + y*cell, x0 + (x+1)*cell - 1, y0 + (y+1)*cell - 1], fill='#22C4B5' if y < 8 else '#178A80')
    im.save(f'public/icon-{size}.png')
