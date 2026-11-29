#!/usr/bin/env python3
"""Decode a complete export, extract scene-aware review frames and a contact sheet."""
import argparse
import json
from pathlib import Path
import subprocess as sp
from PIL import Image, ImageDraw

ap=argparse.ArgumentParser(description=__doc__)
ap.add_argument('video',type=Path)
ap.add_argument('--project',type=Path)
ap.add_argument('--output-dir',type=Path,required=True)
a=ap.parse_args()
meta=json.loads(sp.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(a.video)]))
v=next(s for s in meta['streams'] if s['codec_type']=='video')
duration=float(meta['format']['duration'])
sp.run(['ffmpeg','-v','error','-i',str(a.video),'-f','null','-'],check=True)
a.output_dir.mkdir(parents=True,exist_ok=True)
# Include every scene midpoint and both sides of each cut, not just evenly spaced stills.
times={min(duration-.05,duration*i/9) for i in range(1,9)}
if a.project:
 p=json.loads(a.project.read_text()); elapsed=0
 for s in p['scenes']:
  times.add(elapsed+s['duration']/2)
  if elapsed: times.update([max(0,elapsed-.20),min(duration-.05,elapsed+.20)])
  elapsed+=s['duration']
frames=[]
for i,t in enumerate(sorted(x for x in times if 0<=x<duration)):
 dest=a.output_dir/f'frame-{i+1:02}-{t:.2f}s.png'
 sp.run(['ffmpeg','-v','error','-y','-ss',str(t),'-i',str(a.video),'-frames:v','1',str(dest)],check=True)
 im=Image.open(dest).convert('RGB'); im.thumbnail((480,270))
 cell=Image.new('RGB',(500,308),'#111b2a');cell.paste(im,((500-im.width)//2,8))
 ImageDraw.Draw(cell).text((12,286),f'{t:.2f}s',fill='white');frames.append(cell)
cols=3;rows=(len(frames)+cols-1)//cols
sheet=Image.new('RGB',(cols*500,rows*308),'#0b1220')
for i,im in enumerate(frames):sheet.paste(im,((i%cols)*500,(i//cols)*308))
sheet.save(a.output_dir/'contact-sheet.png')
report={'video':str(a.video.resolve()),'duration':duration,'size':[v['width'],v['height']], 'codec':v['codec_name'],'decoded_without_errors':True,'sampled_frames':len(frames),'visual_review':'not yet reviewed','audio_review':'not yet reviewed' if any(s['codec_type']=='audio' for s in meta['streams']) else 'no audio track'}
(a.output_dir/'checks.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
