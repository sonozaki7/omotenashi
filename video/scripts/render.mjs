import { execFileSync } from "node:child_process";
import { accessSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { poster, scenes, teaser } from "../src/scenes.ts";

const video = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(video, "..");
const media = join(root, "docs/media");
const ffmpeg = process.env.FFMPEG ?? "/opt/homebrew/bin/ffmpeg";
const ffprobe = process.env.FFPROBE ?? "/opt/homebrew/bin/ffprobe";
const defaultKokoro = "/Users/so/Desktop/Project/pinpoint/demo/film";
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const W = 1920, H = 1080, STEP_MS = 250, FPS = 24, LEAD = 0.375, TAIL = 0.875;
const sec = (ms) => (ms / 1000).toFixed(3);
const installedHere = createRequire(join(video, "package.json"));
const sharedInstall = createRequire(join(root, "apps/glasses/package.json"));
const pinned = JSON.parse(readFileSync(join(video, "package.json"), "utf8")).devDependencies;

function load(name) {
  const use = [installedHere, sharedInstall].find((require) => {
    try { return require(`${name}/package.json`).version === pinned[name]; }
    catch { return false; }
  });
  if (!use) throw new Error(`Need ${name}@${pinned[name]}. Run npm ci --prefix video, or use the matching glasses install.`);
  return use(name);
}

function run(bin, args) {
  try {
    return execFileSync(bin, args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  } catch (error) {
    throw new Error(`${bin} failed: ${error.stderr?.trim() || error.message}`, { cause: error });
  }
}

const ff = (...args) => run(ffmpeg, ["-hide_banner", "-nostdin", "-v", "error", "-y", ...args]);
const probe = (path) => JSON.parse(run(ffprobe, ["-v", "error", "-show_format", "-show_streams", "-of", "json", path]));
const clip = (id) => scenes.find((scene) => scene.id === id) ?? (() => { throw new Error(`Unknown scene: ${id}`); })();
const stepCeil = (seconds) => Math.ceil(seconds * 1000 / STEP_MS) * STEP_MS;

function narrate(work) {
  const python = process.env.KOKORO_PYTHON ?? join(defaultKokoro, ".venv/bin/python");
  const model = process.env.KOKORO_MODEL ?? join(defaultKokoro, ".models/kokoro-v1.0.onnx");
  const voices = process.env.KOKORO_VOICES ?? join(defaultKokoro, ".models/voices-v1.0.bin");
  const lines = scenes.map(({ id, narration, speech }) => ({ id, text: speech ?? narration, out: join(work, `voice-${id}.wav`) }));
  const job = join(work, "kokoro.json");
  try {
    for (const path of [python, model, voices]) accessSync(path);
    writeFileSync(job, JSON.stringify({ model, voices, voice: "af_heart", speed: 0.98, lang: "en-us", result: join(work, "kokoro-result.json"), lines }));
    process.stdout.write(run(python, [join(video, "scripts/kokoro_tts.py"), job]));
    console.log("Narration: Kokoro-82M (af_heart)");
  } catch (error) {
    console.warn(`Kokoro unavailable; using macOS Samantha. ${String(error.message).split("\n")[0]}`);
    for (const { id, text, out } of lines) {
      const aiff = join(work, `voice-${id}.aiff`);
      run("/usr/bin/say", ["-v", "Samantha", "-r", "166", "-o", aiff, text]);
      ff("-i", aiff, "-ac", "1", "-ar", "24000", out);
    }
  }

  let start = 0;
  const timeline = new Map();
  for (const line of lines) {
    const { id, out } = line;
    const scene = clip(id);
    const voiceSec = Number(probe(out).format.duration);
    if (!(voiceSec > 0)) throw new Error(`No usable narration for ${id}`);
    const beats = scene.beats ?? [];
    const last = beats.at(-1)?.at ?? 0;
    if (beats.some((cue, i) => cue.at % STEP_MS || cue.at < 0 || (i > 0 && cue.at < beats[i-1].at))) {
      throw new Error(`Cues for ${id} must be sorted and land on a ${STEP_MS} ms grid.`);
    }
    const duration = stepCeil(Math.max(LEAD + voiceSec + TAIL, scene.minimum, last / 1000 + 1.5));
    const audioName = `audio-${id}.wav`;
    const samples = duration * 48;
    const filters = [
      "loudnorm=I=-17:TP=-2:LRA=7",
      "aresample=48000",
      "asetpts=N/SR/TB",
      `adelay=${LEAD * 1000}:all=1`,
      `apad=whole_len=${samples}`,
      `atrim=end_sample=${samples}`,
      "asetpts=N/SR/TB",
    ];
    const audioPath = join(work, audioName);
    ff("-i", out, "-af", filters.join(","), "-ac", "1", "-c:a", "pcm_s16le", audioPath);
    if (Number(probe(audioPath).streams[0]?.duration_ts) !== samples) {
      throw new Error(`Audio padding produced the wrong length for ${id}`);
    }
    timeline.set(id, { start, duration, voiceSec, audioName, frames: [] });
    start += duration;
  }
  const teaserLength = teaser.reduce((sum, id) => sum + timeline.get(id).duration, 0);
  if (start > 180_000 || teaserLength < 30_000 || teaserLength > 40_000) {
    throw new Error(`Check the timing: main ${sec(start)}s; teaser ${sec(teaserLength)}s.`);
  }
  return timeline;
}

async function capture(work, timeline) {
  const { createServer } = load("vite");
  const { chromium } = load("playwright");
  const server = await createServer({
    configFile: false, root: video, logLevel: "error",
    server: { host: "127.0.0.1", port: 0, fs: { allow: [root] }, hmr: false, watch: null },
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--disable-gpu"] });
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("response", (response) => {
      if (response.status() >= 400 && !response.url().endsWith("favicon.ico")) errors.push(`${response.status()} ${response.url()}`);
    });
    await page.goto(new URL("stage.html", server.resolvedUrls.local[0]).href);
    await page.evaluate(() => document.fonts.ready);
    try { await page.waitForFunction(() => Boolean(window.film), { timeout: 5000 }); }
    catch (error) { throw new Error(`The stage did not load: ${errors.join("; ") || error.message}`); }
    let count = 0;
    for (let index = 0; index < scenes.length; index++) {
      const scene = scenes[index];
      const shot = timeline.get(scene.id);
      for (let at = 0; at < shot.duration; at += STEP_MS) {
        const changed = await page.evaluate(({ index, at, start }) => window.film.frame(index, at, start), { index, at, start: shot.start });
        if (!changed) continue;
        const overflow = await page.evaluate(() => {
          const r = (s) => document.querySelector(s).getBoundingClientRect();
          const visible = (s) => !document.querySelector(s).hidden;
          const items = [];
          if (visible("#feature")) {
            if (r("#board").bottom > r("footer").top - 12) items.push("context card height");
            if (r(".under").bottom > r("footer").top + 1) items.push("HUD legend height");
            if (r("#board").right > r("footer").right + 1) items.push("context card width");
            for (const id of ["#heard", "#gesture"]) {
              if (visible(id) && r(id).right > r(".under").right) items.push(id);
            }
          }
          if (r("#caption").right > r("#count").left + 1) items.push("caption width");
          return items;
        });
        if (overflow.length) throw new Error(`Stage overflow in ${scene.id} at ${at}ms: ${overflow.join(", ")}`);
        const file = `frame-${String(count++).padStart(4, "0")}.png`;
        // Let text and canvas changes finish painting before freezing a film frame.
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.screenshot({ path: join(work, file) });
        shot.frames.push({ at, file });
        if (errors.length) throw new Error(errors.join("; "));
      }
      if (shot.frames[0]?.at !== 0) throw new Error(`Missing first frame for ${scene.id}`);
      console.log(`${scene.id.padEnd(16)} ${sec(shot.duration).padStart(6)}s   ${shot.frames.length} key frames`);
    }
    const evidence = await page.evaluate(() => window.film.evidence());
    console.log(JSON.stringify(evidence, null, 2));
    const required = {
      table: ["table"], note: ["confirm", "guest"], kitchen: ["confirm"],
      reply: ["messages", "replies"], coach: ["coach", "coach-card"],
      draft: ["table"], fire: ["table"], variation: ["guest"], handover: ["notes"],
    };
    for (const [scene, screens] of Object.entries(required)) {
      for (const screen of screens) {
        if (!evidence.trace[scene]?.includes(screen)) throw new Error(`Scene ${scene} never showed the real ${screen} screen`);
      }
    }
    for (const moment of ["source and unknown explained", "waiter coach card", "note saved to Dana seat 2",
      "order draft: no kitchen effect", "order explicitly sent", "walk-in stays unknown",
      "kitchen reply still checking", "handover keeps note and open request",
      ...["kitchen", "manager"].flatMap((id) => ["sent", "seen"].map((status) => `${id}: ${status}`))]) {
      if (!evidence.keyMoments.includes(moment)) throw new Error(`Missing moment: ${moment}`);
    }
  } finally {
    try { await browser?.close(); }
    finally { await server.close(); }
  }
}

function edit(work, timeline, ids, name) {
  const shots = ids.map((id) => timeline.get(id));
  const duration = shots.reduce((n, s) => n + s.duration, 0);
  const manifest = ["ffconcat version 1.0"];
  for (const shot of shots) {
    shot.frames.forEach(({ file, at }, index) => {
      const next = shot.frames[index + 1]?.at ?? shot.duration;
      manifest.push(`file '${file}'`, `option framerate ${1000 / STEP_MS}`, `duration ${sec(next - at)}`);
    });
  }
  // Closing sentinel gives the last held image its full duration; -t excludes the sentinel.
  manifest.push(`file '${shots.at(-1).frames.at(-1).file}'`, `option framerate ${1000 / STEP_MS}`);
  const framesList = join(work, `${name}-frames.ffconcat`);
  const audioList = join(work, `${name}-audio.ffconcat`);
  writeFileSync(framesList, manifest.join("\n") + "\n");
  writeFileSync(audioList, shots.map(({ audioName }) => `file '${audioName}'`).join("\n") + "\n");
  const path = join(work, `omotenashi-${name}.mp4`);
  ff("-f", "concat", "-safe", "0", "-i", framesList, "-f", "concat", "-safe", "1", "-i", audioList,
    "-map", "0:v:0", "-map", "1:a:0", "-vf", `fps=${FPS}`, "-t", sec(duration),
    "-c:v", "libx264", "-preset", "medium", "-tune", "stillimage", "-crf", "16", "-g", "48", "-threads", "4", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", path);
  const { streams, format } = probe(path);
  const v = streams.find((item) => item.codec_type === "video");
  const a = streams.find((item) => item.codec_type === "audio");
  if (v?.codec_name !== "h264" || v.width !== W || v.height !== H || v.pix_fmt !== "yuv420p"
      || a?.codec_name !== "aac" || Math.abs(Number(v.duration) * 1000 - duration) > 45
      || Math.abs(Number(a.duration) * 1000 - duration) > 100 || Number(format.size) > 25_000_000) {
    throw new Error(`Unexpected export properties for ${name}: ${JSON.stringify({ format, v, a })}`);
  }
  console.log(`${name}: ${format.duration}s · ${(Number(format.size)/1_000_000).toFixed(2)} MB · ${W}×${H} · H.264/AAC`);
}

function timestamp(ms) {
  return new Date(Math.round(ms)).toISOString().slice(11, 23).replace(".", ",");
}
function captionChunks(narration) {
  const chunks = [];
  for (const sentence of narration.match(/[^.!?]+[.!?]*/g) ?? []) {
    const lines = [];
    for (const word of sentence.trim().split(/\s+/)) {
      if (!lines.length || lines.at(-1).length + word.length + 1 > 46) lines.push(word);
      else lines[lines.length - 1] += ` ${word}`;
    }
    for (let i = 0; i < lines.length; i += 2) chunks.push(lines.slice(i, i + 2).join("\n"));
  }
  // Combine short neighboring chunks when both fit without a third line.
  for (let i = 0; i + 1 < chunks.length; i++) {
    if (!chunks[i].includes("\n") && !chunks[i + 1].includes("\n")) {
      chunks.splice(i, 2, `${chunks[i]}\n${chunks[i + 1]}`);
    }
  }
  return chunks;
}

function subtitles(work, timeline) {
  const cues = [];
  for (const { id, narration } of scenes) {
    const { start, voiceSec } = timeline.get(id);
    const chunks = captionChunks(narration);
    const weight = (text) => text.trim().split(/\s+/).length + (/[.!?]$/.test(text) ? 1 : 0);
    const total = chunks.reduce((sum, chunk) => sum + weight(chunk), 0);
    let elapsed = 0;
    for (const [index, chunk] of chunks.entries()) {
      const begin = start + (LEAD + elapsed / total * voiceSec) * 1000;
      elapsed += weight(chunk);
      const end = start + (LEAD + elapsed / total * voiceSec + (index === chunks.length - 1 ? 0.35 : 0)) * 1000;
      cues.push(`${cues.length + 1}\n${timestamp(begin)} --> ${timestamp(end)}\n${chunk}\n`);
    }
  }
  writeFileSync(join(work, "omotenashi-demo.srt"), cues.join("\n"));
}

mkdirSync(join(video, ".work"), { recursive: true });
const work = mkdtempSync(join(video, ".work", "render-"));
try {
  const timeline = narrate(work);
  await capture(work, timeline);
  edit(work, timeline, scenes.map(({ id }) => id), "demo");
  edit(work, timeline, teaser, "teaser");
  subtitles(work, timeline);
  const posterTime = timeline.get(poster.scene).start + poster.at;
  ff("-ss", sec(posterTime), "-i", join(work, "omotenashi-demo.mp4"), "-frames:v", "1", "-q:v", "2",
    join(work, "omotenashi-demo-poster.jpg"));
  mkdirSync(media, { recursive: true });
  for (const name of ["omotenashi-demo.mp4", "omotenashi-teaser.mp4", "omotenashi-demo-poster.jpg", "omotenashi-demo.srt"]) {
    renameSync(join(work, name), join(media, name));
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
