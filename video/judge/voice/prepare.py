import json,pathlib,re,os
p=pathlib.Path(__file__).resolve().parent
texts=[
('intro',12,"Harbor Table is our fictional demo bistro. The account, cloud saving, and assistant calls are real. Meet Aya, starting her first shift."),
('signup',22,"Start with a free account. This is the public sign-up flow. An account lets Aya save training and notes across visits. Practice is also available without signing up. Keep the account recovery secret private; never share it with guests or show it on screen."),
('source',18,"Training starts with the venue's own material. Here, Harbor Table provides its menu and service guidance. Aya needs useful answers for this restaurant, not a general conversation. Harbor Table and the people in this story are fictional examples."),
('local-helper',18,"A local helper turns that source into structured lessons, using the owner's already signed-in Claude Code or Codex on their computer. This run uses actual local Claude calls. Review the source-based lessons before staff rely on them."),
('import',22,"Now import the prepared training, review the content, and save it to the live account. The helper runs on a computer; this is not hosted, one-click generation or an API key inside the glasses. The lessons should reflect the venue source, with a person checking the result."),
('reader',20,"Reloading confirms the lesson is saved. Even AI gives conversational help. Omotenashi adds a seat-by-seat service workflow, with training, guest notes, and team acknowledgements kept separate from resolved requests. Aya can return to the lesson whenever she needs it."),
('practice',21,"In browser Practice, Aya works through a service moment and asks the Coach for help. She records Dana's dressing preference as a seat note, so that detail is easier to remember. These inputs are typed, not microphone recordings. The browser demonstrates the workflow; it does not prove physical glasses behavior."),
('telegram',20,"This separate, earlier recording shows a real Telegram reply, with the owner acting as the kitchen. The request had already been delivered before recording began. It is not a new request from this practice session. The dietary question remains unresolved, so staff should follow up rather than guess."),
('omakase',9,"For an omakase example, learn the venue's explanation, then check guest needs with the team. Never invent an allergy answer."),
('finish',12,"Try Practice, or create a free account to save your own venue training. Review generated lessons, protect private notes, and confirm team answers before serving.")]
start=0; scenes=[]
for i,(name,window,text) in enumerate(texts):
 scenes.append(dict(id=i,name=name,start=start,window=window,text=text,out=str(p/f'source-{i:02d}.wav')));start+=window
print('Words:',sum(len(s['text'].split()) for s in scenes),'Total:',start)
json.dump(scenes,open(p/'narration.json','w'),indent=2)
job=dict(model=os.environ.get('KOKORO_MODEL',str(pathlib.Path.home()/'.local/share/kokoro/kokoro-v1.0.onnx')),voices=os.environ.get('KOKORO_VOICES',str(pathlib.Path.home()/'.local/share/kokoro/voices-v1.0.bin')),voice='af_heart',speed=1.0,lang='en-us',result=str(p/'source-durations.json'),lines=[dict(id=str(s['id']),text=s['text'],out=s['out']) for s in scenes])
json.dump(job,open(p/'kokoro-job.json','w'),indent=2)
