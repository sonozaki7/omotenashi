"""Export the exact cinematic manifest's accessible captions, poster, and teaser."""
from pathlib import Path
import json,subprocess as sp
root=Path(__file__).resolve().parents[2]; media=root/'docs/media'
p=json.loads((Path(__file__).parent/'project.json').read_text())
copy=[
'Your first shift. A little calmer. A realistic story at fictional Harbor Table. Browser app footage, not filmed through glasses.',
'Aya’s first shift: Coach shows a short next-step prompt in the actual Practice display.',
'Dana at table 4, seat 2 asks for dressing on the side. The typed note appears in a preview before saving.',
'The saved preference is on Dana’s guest card. This is fictional Practice, using the real app.',
'A separate earlier owner-demo: a real Telegram kitchen reply returns to the app. The owner acts as kitchen. This different dietary question is not cleared; wait for confirmation.',
'At the omakase counter too: seats and next course appear in the actual fictional Practice display.',
'Care is in the small things. Try a shift, free. No account needed for Practice. Always check dietary needs with your kitchen.'
]
def stamp(t,sep):
 n=round(t*1000);return f'{n//3600000:02d}:{n//60000%60:02d}:{n//1000%60:02d}{sep}{n%1000:03d}'
vtt=['WEBVTT\n'];srt=[];at=0
for i,(scene,text) in enumerate(zip(p['scenes'],copy),1):
 end=at+scene['duration'];vtt.append(f'{stamp(at,".")} --> {stamp(end,".")}\n{text}\n');srt.append(f'{i}\n{stamp(at,",")} --> {stamp(end,",")}\n{text}\n');at=end
(media/'omotenashi-demo.vtt').write_text('\n'.join(vtt));(media/'omotenashi-demo.srt').write_text('\n'.join(srt))
for args in [['-ss','1.7','-i',str(media/'omotenashi-demo.mp4'),'-frames:v','1','-q:v','2',str(media/'omotenashi-demo-poster.jpg')],['-i',str(media/'omotenashi-demo.mp4'),'-t','20','-an','-c:v','libx264','-crf','19','-pix_fmt','yuv420p','-movflags','+faststart',str(media/'omotenashi-teaser.mp4')]]:sp.run(['ffmpeg','-v','error','-y',*args],check=True)
print('Exported matching poster, captions and 20-second silent teaser.')
