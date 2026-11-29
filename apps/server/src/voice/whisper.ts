// Speech to text with whisper.cpp, as in Pinpoint Cloud: the glasses post raw 16 kHz s16le PCM, it is
// wrapped in a WAV file in a temp folder, transcribed, and the file is deleted in `finally`.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Env } from "../env.js";
import { resolveWhisperModel } from "./model.js";
import { isWav, pcmToWav } from "./wav.js";

const TIMEOUT_MS = 60_000;

export interface Transcriber {
  transcribe(audio: Buffer): Promise<string>;
}

export function cleanTranscript(text: string): string {
  return text
    .replace(/\[\d{2}:\d{2}:\d{2}[^\]]*\]/g, " ")
    .replace(/\[(BLANK_AUDIO|MUSIC|NOISE|INAUDIBLE)\]|\((?:music|noise|laughs?|applause)\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function run(model: string, file: string, threads: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("whisper-cli", ["-m", model, "-f", file, "-l", "en", "-nt", "-np", "-t", String(threads)], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("whisper-cli timed out"));
    }, TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => { if (stdout.length < 100_000) stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < 8_000) stderr += chunk.toString("utf8"); });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`whisper-cli could not start: ${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(cleanTranscript(stdout));
      else reject(new Error(`whisper-cli exited ${code}: ${stderr.trim().slice(-200)}`));
    });
  });
}

export function oneVoiceJob(work: (audio: Buffer) => Promise<string>): Transcriber {
  // One bounded CPU job per service: rotated caller IDs cannot spawn unlimited processes.
  let active = false;
  return {
    async transcribe(audio: Buffer): Promise<string> {
      if (audio.length < 3_200) return ""; // under 0.1 s: nothing said
      if (active) throw Object.assign(new Error("Voice transcription is busy. Please try again shortly."), { status: 429 });
      active = true;
      try { return await work(audio); }
      finally { active = false; }
    },
  };
}

export function createWhisper(env: Env): Transcriber {
  return oneVoiceJob(async audio => {
      let file: string | undefined;
      try {
        const wav = isWav(audio) ? audio : pcmToWav(audio);
        const model = await resolveWhisperModel(env);
        const dir = path.join(env.dataDir, "tmp");
        fs.mkdirSync(dir, { recursive: true });
        file = path.join(dir, `voice-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
        fs.writeFileSync(file, wav);
        return await run(model, file, env.whisperThreads);
      } finally {
        if (file) fs.rmSync(file, { force: true });
      }
  });
}
