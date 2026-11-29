from PIL import Image
PPU=1200
for p,L in (("left",1.30),("mid",.90),("right",1.30)):
    im=Image.open(f"out/F_{p}_cloth.png").convert("RGBA")
    box=(round((.16-.01)*PPU),0,round((.16+.5+.01)*PPU),round((.055+.062+L+.01)*PPU))
    c=im.crop(box); c=c.resize((round(c.size[0]*.96),round(c.size[1]*.96)),Image.LANCZOS)
    c.save(f"web/noren-{p}.png"); print(p,c.size,im.getbbox(),box)
