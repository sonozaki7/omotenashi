"""Omotenashi original editorial motion direction; no generic starter artwork."""
import math
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont,ImageFilter
from render_demo import ease, sample, resolve
IVORY='#fffaf3'; INK='#301a17'; RED='#c44127'; MUTED='#785a50'; LINE='#e8d6c8'
class BrandCompositor:
 def __init__(self,p,base,w,h):
  self.p,self.base,self.w,self.h=p,base,w,h;self.s=w/1920;self.cache={};self.bg=Image.new('RGB',(w,h),IVORY);self.images={}
 def font(self,n,bold=False,serif=False):
  key=(n,bold,serif)
  if key not in self.cache:
   name='instrument-serif-regular.ttf' if serif else 'inter-bold.ttf' if bold else 'inter-var-latin.ttf'
   self.cache[key]=ImageFont.truetype(str(self.base/'assets'/name),max(8,round(n*self.s)))
  return self.cache[key]
 def txt(self,im,text,x,y,n=32,color=INK,bold=False,serif=False,spacing=1.14):
  d=ImageDraw.Draw(im); f=self.font(n,bold,serif)
  for i,line in enumerate(text.split('\n')):d.text((x*self.s,(y+i*n*spacing)*self.s),line,font=f,fill=color,anchor='lt')
 def rect(self,im,box,fill,outline=None,r=24):
  ImageDraw.Draw(im).rounded_rectangle(tuple(v*self.s for v in box),radius=r*self.s,fill=fill,outline=outline,width=max(1,round(self.s)))
 def pic(self,im,name,box,contain=True):
  if name not in self.images:self.images[name]=Image.open(self.base/'assets'/name).convert('RGBA')
  a=self.images[name].copy(); x,y,w,h=box;factor=min(w*self.s/a.width,h*self.s/a.height) if contain else max(w*self.s/a.width,h*self.s/a.height);a=a.resize((round(a.width*factor),round(a.height*factor)),Image.Resampling.LANCZOS);im.paste(a,(round(x*self.s+(w*self.s-a.width)/2),round(y*self.s+(h*self.s-a.height)/2)),a)
 def mark(self,im,x,y,z=1):
  d=ImageDraw.Draw(im)
  for a,b,c,e in [(0,0,64,10),(3,14,20,62),(24,14,40,51),(44,14,61,62)]:d.rectangle(((x+a*z)*self.s,(y+b*z)*self.s,(x+c*z)*self.s,(y+e*z)*self.s),fill=RED)
 def header(self,im,label):
  self.mark(im,84,66,.55);self.txt(im,'Omotenashi',133,65,29,bold=True);self.txt(im,label,1050,72,19,MUTED)
  ImageDraw.Draw(im).line((84*self.s,126*self.s,1836*self.s,126*self.s),fill=LINE,width=max(1,round(self.s)))
 def screen(self,im,footage,box,t):
  x,y,w,h=box;target=(round(w*self.s),round(h*self.s));f=footage.copy();f.thumbnail(target,Image.Resampling.LANCZOS);px=round(x*self.s+(target[0]-f.width)/2);py=round(y*self.s+(target[1]-f.height)/2)
  sh=Image.new('RGBA',im.size);ImageDraw.Draw(sh).rounded_rectangle((px,py+20*self.s,px+f.width,py+f.height+20*self.s),radius=24*self.s,fill=(61,24,10,34));im.paste(Image.alpha_composite(im.convert('RGBA'),sh.filter(ImageFilter.GaussianBlur(22*self.s))).convert('RGB'))
  self.rect(im,(px/self.s-8,py/self.s-8,(px+f.width)/self.s+8,(py+f.height)/self.s+8),'#201713',r=20)
  mask=Image.new('L',f.size);ImageDraw.Draw(mask).rounded_rectangle((0,0,f.width-1,f.height-1),radius=12*self.s,fill=255);im.paste(f,(px,py),mask)
 def frame(self,s,t,footage=None):
  im=self.bg.copy(); scene=s['style'];en=ease(t/.85);drift=(1-en)*30
  if scene=='intro':
   self.header(im,'HEADS-UP HOSPITALITY / EVEN G2')
   self.txt(im,'Your first shift.',84,275+drift,100,serif=True)
   self.txt(im,'A little calmer.',84,395+drift,108,RED,serif=True)
   self.txt(im,'The next step. The small details.\nRight there when you need them.',90,585,34,MUTED)
   # Original website noren, re-choreographed as a curtain reveal.
   self.pic(im,'noren-rod.webp',(1080,145,650,65))
   for i,n in enumerate(['left','mid','right']):
    sway=math.sin(t*1.2+i*.4)*4
    self.pic(im,'noren-'+n+'.webp',(1055+i*215+sway,210+(1-en)*60,260,585))
   self.txt(im,'A realistic story at Harbor Table',90,885,25,bold=True)
   self.txt(im,'Fictional bistro · browser app footage · not filmed through glasses',90,936,21,MUTED)
  elif scene in ('coach','preview','saved','counter'):
   self.header(im,'HARBOR TABLE / FICTIONAL PRACTICE' if scene!='counter' else 'OMAKASE COUNTER / FICTIONAL PRACTICE')
   self.txt(im,s['step'],84,214+drift,24,RED,bold=True)
   self.txt(im,s['title'],84,285+drift,76,serif=True)
   self.txt(im,s['subtitle'],90,610,29,MUTED)
   # No crop/zoom inside HUD: all product text and the result remain authentic.
   self.screen(im,footage,(640,248,1190,640),t)
   self.txt(im,s.get('caption','Actual browser Practice display. Typed input.'),660,921,22,MUTED)
   if scene=='saved':
    self.rect(im,(90,787,500,913),'#f3e1d2',r=16);self.txt(im,'DANA · TABLE 4 · SEAT 2',112,810,20,RED,bold=True);self.txt(im,'A preference, remembered.',112,852,23,bold=True)
  elif scene=='reply':
   self.header(im,'REAL OWNER-DEMO / EARLIER BROWSER CAPTURE')
   self.txt(im,'Ask. Don’t guess.',84,210+drift,96,serif=True)
   self.txt(im,'The kitchen is checking.',90,390,37,bold=True)
   self.txt(im,'Wait for confirmation.\nThen answer your guest.',90,472,36,MUTED)
   self.screen(im,footage,(920,350,880,500),t)
   self.txt(im,'A real Telegram reply returns to the app.',940,909,24,MUTED)
   # Original confirmation-route artwork: signals, not an invented app widget.
   for i,label in enumerate(['Question','Seen','Reply']):
    x=100+i*240;p=ease((t-i*.5)/.5)
    self.rect(im,(x,740+(1-p)*20,x+196,824+(1-p)*20),'#f5e4d5',r=14)
    self.txt(im,label,x+22,766+(1-p)*20,25,RED,bold=True)
    if i<2:
     d=ImageDraw.Draw(im); yy=782*self.s;xx=(x+207)*self.s
     d.line((xx,yy,xx+24*self.s,yy),fill=RED,width=max(1,round(2*self.s)))
     d.line((xx+16*self.s,yy-7*self.s,xx+24*self.s,yy,xx+16*self.s,yy+7*self.s),fill=RED,width=max(1,round(2*self.s)))
   self.txt(im,'Owner acting as kitchen. Different dietary question; not cleared. No physical G2 test.',90,985,21,MUTED)
  elif scene=='end':
   self.header(im,'START WITH PRACTICE / NO ACCOUNT NEEDED')
   self.mark(im,150,230,1.3); self.txt(im,'Care is in',150,400+drift,110,serif=True);self.txt(im,'the small things.',150,533+drift,110,RED,serif=True)
   self.txt(im,'Try a shift. Free.',155,745,38,bold=True);self.txt(im,'omotenashi.qolso.com',155,831,30,MUTED)
   # Original website dish artwork, gently composed as a hospitality place setting.
   self.pic(im,'plate.webp',(1150,275,650,600))
   self.pic(im,'dressing.webp',(1415+ease(t/2)*180,470,210,230))
   self.txt(im,'Bistro floor. Omakase counter.',1100,884,29,bold=True)
   self.txt(im,'Always check dietary needs with your kitchen.',155,973,21,MUTED)
  # Synchronized short reveal, no every-card bounce or pointless perpetual zoom.
  if t<.25:im=Image.blend(self.bg,im,ease(t/.25))
  if t>s['duration']-.18:im=Image.blend(self.bg,im,ease((s['duration']-t)/.18))
  return im
