"""Original Omotenashi editorial layouts; real footage is composited, never redrawn."""
from PIL import Image,ImageDraw
from base_compositor import BrandCompositor as Base, IVORY,INK,RED,MUTED,LINE
class BrandCompositor(Base):
 def background(self,s):
  if s['style'] in ('intro','end'):
   im=super().frame({**s,'duration':1000},3)
   if s['style']=='intro':
    self.rect(im,(80,565,1045,735),IVORY,r=0)
    self.txt(im,'Waiter training, guest notes,\nand kitchen follow-up—on G2.',90,585,34,MUTED)
    self.rect(im,(80,865,1050,1004),IVORY,r=0)
    self.txt(im,'Meet Aya. Her first shift at Harbor Table.',90,890,27,bold=True)
    self.txt(im,'Fictional venue. Real account, cloud saves and assistant calls.',90,943,23,MUTED)
   else:
    self.rect(im,(80,720,1080,931),IVORY,r=0)
    self.txt(im,'Try Practice. Or create a Free account.',155,745,32,bold=True)
    self.txt(im,'omotenashi.qolso.com',155,825,33,RED)
   return im
  im=self.bg.copy();self.header(im,s.get('eyebrow','A FIRST SHIFT / HARBOR TABLE'))
  if s['style']=='helper':
   self.txt(im,'From your source. To your lessons.',84,185,73,serif=True)
   self.txt(im,'RECORDED LOCAL RESULT · MANUAL COMPUTER WORKFLOW',90,296,22,RED,bold=True)
   boxes=[(90,375,575,900),(665,375,1195,900),(1285,375,1830,900)]
   for b in boxes:self.rect(im,b,'#f5e9de',LINE,r=20)
   self.txt(im,'01 / VENUE SOURCE',120,410,21,RED,bold=True)
   self.txt(im,'Harbor Table',120,464,40,serif=True)
   self.txt(im,'Menu + service guidance\nFive selected menu records\nKitchen-check reminders',120,550,25,MUTED,spacing=1.6)
   self.txt(im,'02 / LOCAL CLAUDE CODE',695,410,21,RED,bold=True)
   self.txt(im,'Existing sign-in.',695,464,40,serif=True)
   self.txt(im,'node curriculum.mjs\n--provider claude\n--input menu-source.txt\n--output curriculum.json',695,550,22,INK,spacing=1.65)
   self.txt(im,'Run on your computer.\nNo AI key inside the glasses.',695,750,24,MUTED)
   self.txt(im,'03 / ACTUAL OUTPUT',1315,410,21,RED,bold=True)
   titles=['Salmon and Burger','Buffalo Wings','Soup and Milkshake','Guest Dietary Questions','Guest Preferences\nand Handover']
   for i,title in enumerate(titles):self.txt(im,f'{i+1:02d}  '+title,1315,485+i*67,23,INK)
   self.txt(im,'Five source-based lessons. Review before use.',90,959,27,bold=True)
   for x in (602,1222):
    d=ImageDraw.Draw(im);sc=self.s;d.line((x*sc,632*sc,(x+35)*sc,632*sc),fill=RED,width=max(1,int(3*sc)));d.polygon([((x+25)*sc,624*sc),((x+39)*sc,632*sc),((x+25)*sc,640*sc)],fill=RED)
   return im
  phone=s['style']=='phone'; full=s['style']=='wide'
  if phone:
   self.txt(im,s['step'],84,212,23,RED,bold=True)
   self.txt(im,s['title'],84,290,78,serif=True)
   self.txt(im,s['subtitle'],90,566,29,MUTED,spacing=1.4)
   self.rect(im,(90,810,690,913),'#f3e1d2',r=16)
   self.txt(im,s.get('note','Actual public account workflow.'),112,835,23,bold=True)
  else:
   self.txt(im,s['step'],84,172,22,RED,bold=True)
   self.txt(im,s['title'],84,220,64,serif=True)
  if s.get('comparison'):
   self.txt(im,'Even AI gives conversational help; Omotenashi adds seat-by-seat service, training and team follow-up.',90,942,26,bold=True)
  else:self.txt(im,s.get('caption','Actual product recording. Idle time trimmed.'),90,973,22,MUTED)
  return im
