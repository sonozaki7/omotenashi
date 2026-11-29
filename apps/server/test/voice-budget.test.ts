import test from 'node:test';
import assert from 'node:assert/strict';
import { oneVoiceJob } from '../src/voice/whisper.js';

test('voice service admits one CPU job and releases the slot after success or failure', async () => {
  let finish!: (text: string) => void;
  let calls = 0;
  const voice = oneVoiceJob(async () => { calls++; return new Promise<string>(done => { finish = done; }); });
  const audio = Buffer.alloc(4000);
  const first = voice.transcribe(audio);
  await assert.rejects(voice.transcribe(audio), (error: unknown) => (error as { status?: number }).status === 429);
  assert.equal(calls, 1);
  finish('Voice curriculum'); assert.equal(await first, 'Voice curriculum');
  const next = voice.transcribe(audio); finish('Next'); assert.equal(await next, 'Next');
  const broken = oneVoiceJob(async () => { throw new Error('fictional failure'); });
  await assert.rejects(broken.transcribe(audio), /fictional failure/);
  await assert.rejects(broken.transcribe(audio), /fictional failure/);
  assert.equal(await voice.transcribe(Buffer.alloc(100)), '');
});
