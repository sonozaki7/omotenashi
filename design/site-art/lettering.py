# White dye-resist lettering mask for one long panel (portrait, 1 : 2.6).
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
font_path, out = sys.argv[1], sys.argv[2]
W,H = 1600, 4160
img = Image.new("L",(W,H),0)
d = ImageDraw.Draw(img)
chars = "おもてなし"
size = 560
f = ImageFont.truetype(font_path, size)
step = 520
y0 = 215
for i,c in enumerate(chars):
    b = d.textbbox((0,0), c, font=f)
    w,h = b[2]-b[0], b[3]-b[1]
    cx = W/2
    cy = y0 + i*step + step/2
    d.text((cx-w/2-b[0], cy-h/2-b[1]), c, font=f, fill=255)
img = img.filter(ImageFilter.GaussianBlur(1.6))
img.save(out)
