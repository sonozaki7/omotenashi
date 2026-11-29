from pathlib import Path
import re,subprocess
root=Path(__file__).resolve().parents[2];media=root/'docs/media';text=(Path(__file__).parent/'voice/captions.srt').read_text();(media/'omotenashi-demo.srt').write_text(text);(media/'omotenashi-demo.vtt').write_text('WEBVTT\n\n'+re.sub(r'(\d{2}:\d{2}:\d{2}),(\d{3})',r'\1.\2',text));subprocess.run(['ffmpeg','-v','error','-y','-ss','3','-i',str(media/'omotenashi-demo.mp4'),'-frames:v','1','-q:v','2',str(media/'omotenashi-demo-poster.jpg')],check=True)
