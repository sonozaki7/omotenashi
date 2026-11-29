import json,pathlib,re,subprocess,wave
import numpy as np
import soundfile as sf
p=pathlib.Path(__file__).resolve().parent
scenes=json.load(open(p/'narration.json')); durations=[]; captions=[]; track=[]
def stamp(t):
 ms=round(t*1000);return f'{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02},{ms%1000:03}'
for s in scenes:
 x,sr=sf.read(s['out'],dtype='float32'); source_sec=len(x)/sr
 lead=.45; rate=max(1,source_sec/(s['window']-lead-.4))
 if rate>1.12: raise RuntimeError(f'Scene {s["id"]} needs shortening')
 if rate>1:
  temp=p/f'stretched-{s["id"]:02}.wav'
  subprocess.run(['/opt/homebrew/bin/ffmpeg','-v','error','-y','-i',s['out'],'-af',f'atempo={rate}','-ar',str(sr),str(temp)],check=True)
  x,sr=sf.read(temp,dtype='float32');temp.unlink()
 peak=float(np.max(np.abs(x))); rms=float(np.sqrt(np.mean(x*x)));gain=min(10**(-21/20)/rms,.88/peak); x=x*gain
 out=np.zeros(round(s['window']*sr),dtype=np.float32);offset=round(lead*sr);out[offset:offset+len(x)]=x
 path=p/f'voice-{s["id"]:02}.wav';sf.write(path,out,sr,subtype='PCM_16');track.append(out)
 s.update(sourceDuration=source_sec,speechDuration=len(x)/sr,duration=s['window'],lead=lead,speedFactor=rate,audio=str(path),sampleRate=sr,peakDbFS=float(20*np.log10(np.max(np.abs(out)))),speechRmsDbFS=float(20*np.log10(np.sqrt(np.mean(x*x)))))
 durations.append({k:s[k] for k in ['id','name','start','sourceDuration','speechDuration','duration','speedFactor','sampleRate','peakDbFS','speechRmsDbFS']})
 chunks=[]
 for sentence in re.split(r'(?<=[.!?])\s+',s['text']):
  words=sentence.split()
  while len(words)>13:
   split=next((i+1 for i,w in enumerate(words[:13]) if i>=6 and w.endswith((',', ';', ':'))),11)
   chunks.append(' '.join(words[:split]));words=words[split:]
  if words:chunks.append(' '.join(words))
 units=[len(c.split()) for c in chunks];total=sum(units);elapsed=0
 for c,n in zip(chunks,units):
  begin=s['start']+lead+elapsed/total*s['speechDuration'];elapsed+=n
  end=s['start']+lead+elapsed/total*s['speechDuration']
  captions.append(dict(scene=s['id'],start=round(begin,3),end=round(end,3),text=c))
sf.write(p/'narration-174s.wav',np.concatenate(track),sr,subtype='PCM_16')
json.dump(scenes,open(p/'narration.json','w'),indent=2);json.dump(durations,open(p/'durations.json','w'),indent=2);json.dump(captions,open(p/'captions.json','w'),indent=2)
(p/'captions.srt').write_text('\n\n'.join(f'{i+1}\n{stamp(c["start"])} --> {stamp(c["end"])}\n{c["text"]}' for i,c in enumerate(captions))+'\n')
for f in sorted(p.glob('*.wav')):
 subprocess.run(['/opt/homebrew/bin/ffmpeg','-v','error','-i',str(f),'-f','null','-'],check=True)
print(json.dumps(durations,indent=2));print('Decoded every WAV successfully. Combined track: 174 seconds.')
