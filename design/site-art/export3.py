from PIL import Image
import json
info={}
for n,src,maxw in (("glasses","F_glasses",1500),("plate","F_plate",1080),("dressing","F_dish",400),("noren-rod","F_rod",1900)):
    im=Image.open(f"out/{src}_cloth.png").convert("RGBA")
    full=im.size
    a=im.getchannel("A").point(lambda v: 255 if v>6 else 0); b=a.getbbox()
    if n!="noren-rod":
        c=im.crop(b)
    else:
        c=im; b=(0,0)+im.size
    if c.size[0]>maxw: c=c.resize((maxw,round(c.size[1]*maxw/c.size[0])),Image.LANCZOS)
    c.save(f"web/{n}.png"); info[n]={"full":full,"bbox":b,"size":c.size}
print(json.dumps(info,indent=0)); json.dump(info,open("web/info.json","w"))
