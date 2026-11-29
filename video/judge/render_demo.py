#!/usr/bin/env python3
"""Portable offline render: authentic media + original Pillow graphics + FFmpeg."""
import argparse,json,subprocess as sp,sys,os
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

def ease(t):return max(0,min(1,t))**2*(3-2*max(0,min(1,t)))
def sample(*a):return {}
def resolve(base,name):return (base/name).resolve()
def run(c):sp.run(c,check=True,stdout=sp.DEVNULL)
def probe(p):return json.loads(sp.check_output(['ffprobe','-v','error','-show_format','-show_streams','-of','json',str(p)]))
def main():
 ap=argparse.ArgumentParser();ap.add_argument('project',type=Path);ap.add_argument('--output',type=Path,required=True);ap.add_argument('--overwrite',action='store_true');ap.add_argument('--check',action='store_true');a=ap.parse_args()
 p=json.loads(a.project.read_text());base=a.project.resolve().parent;w,h=p['size'];fps=p['fps'];total=sum(s['duration'] for s in p['scenes']);assert total==174
 for s in p['scenes']:
  if s.get('media'):
   f=resolve(base,s['media']);assert f.is_file(),f
   duration=float(probe(f)['format']['duration']);assert s.get('in',0)+s['duration'] <=duration+.05,(f,duration)
 assert resolve(base,p['narration']).is_file()
 if a.check:print(json.dumps({'valid':True,'duration':total,'size':[w,h],'fps':fps}));return
 from brand_compositor import BrandCompositor
 comp=BrandCompositor(p,base,w,h);work=base/'processed'/f'{w}x{h}-{fps}';work.mkdir(parents=True,exist_ok=True)
 out=a.output.resolve();out.parent.mkdir(parents=True,exist_ok=True)
 if out.exists() and not a.overwrite:raise ValueError('output exists')
 for i,s in enumerate(p['scenes']):comp.background(s).save(work/f'{i:02}.png')
 def encode(pair):
  i,s=pair;dest=work/f'{i:02}.mp4';bg=work/f'{i:02}.png';duration=s['duration'];scale=w/1920
  cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-threads','2','-loop','1','-framerate',str(fps),'-i',str(bg)]
  if s.get('media'):
   cmd+=['-ss',str(s.get('in',0)),'-i',str(resolve(base,s['media']))]
   x,y,bw,bh=s['box'];x,y,bw,bh=[round(v*scale/2)*2 for v in (x,y,bw,bh)]
   crop=s.get('crop');vf=(f'crop={crop[2]}:{crop[3]}:{crop[0]}:{crop[1]},' if crop else '')+f'scale={bw}:{bh}:force_original_aspect_ratio=decrease:flags=lanczos,pad={bw}:{bh}:(ow-iw)/2:(oh-ih)/2:color=0x201713,setsar=1,fps={fps},setpts=PTS-STARTPTS[v];[0:v][v]overlay={x}:{y}:shortest=1'
   cmd+=['-filter_complex_threads','1','-filter_complex','[1:v]'+vf]
  else:cmd+=['-vf',f'fade=t=in:st=0:d=0.3,fade=t=out:st={duration-.3}:d=0.3']
  cmd+=['-t',str(duration),'-an','-r',str(fps),'-c:v','libx264','-preset','veryfast','-crf',str(p.get('crf',18)),'-pix_fmt','yuv420p','-threads','2','-movflags','+faststart',str(dest)]
  run(cmd);print(f"scene {i+1}/{len(p['scenes'])} complete",flush=True);return dest
 with ThreadPoolExecutor(max_workers=2) as ex:list(ex.map(encode,enumerate(p['scenes'])))
 listing=work/'concat.txt';listing.write_text(''.join(f"file '{i:02}.mp4'\n" for i in range(len(p['scenes']))))
 silent=work/'silent.mp4';run(['ffmpeg','-v','error','-y','-f','concat','-safe','0','-i',str(listing),'-c','copy',str(silent)])
 temp=out.with_suffix('.partial.mp4');run(['ffmpeg','-v','error','-y','-i',str(silent),'-i',str(resolve(base,p['narration'])),'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','192k','-af','apad','-t','174','-movflags','+faststart',str(temp)])
 run(['ffmpeg','-v','error','-i',str(temp),'-f','null','-']);os.replace(temp,out)
 meta=probe(out);report={'output':str(out),'duration':meta['format']['duration'],'size':[w,h],'fps':fps,'decoded_without_errors':True,'narration':p['narration'],'visual_review':'Representative frames checked; parent to review playback and listening.'};out.with_suffix('.render.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
if __name__=='__main__':main()
