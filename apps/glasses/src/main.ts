// The app shell: one state machine (model.ts), one screen builder (hud.ts), three outputs (the glasses
// through Even Hub, the phone mirror canvas, and the words on the phone page), two floor sources.

import "./style.css";
import type { Floor, Mode } from "../../../shared/contract";
import { iconSvg, isIconId, type IconId } from "../../../shared/icons";
import { connectEven } from "./even";
import type { Input } from "./events";
import { hudFor } from "./hud";
import {
  ambient,
  floorChanged,
  handle,
  initialUi,
  maybeInterrupt,
  tickUi,
  voiceContext,
  type Command,
  type State,
} from "./model";
import { paintHud, rasterizeImage } from "./paint";
import { CloudSource, SampleSource, deviceId, type FloorSource } from "./source";
import { PcmRecorder, SilenceGate } from "./voice";
import { CUSTOMER_SESSION_KEY, mountCustomerPanel, trustedCustomerApiBase, type CustomerSession } from "./customer-panel";
import { createPersonalReader, readerHud } from "./personal-reader";

const params = new URLSearchParams(location.search);
const DEVICE_BUILD = import.meta.env.MODE === "evenhub";
const DEFAULT_API = DEVICE_BUILD ? "https://omotenashi-api.qolso.com" : "";
const storage = (() => { try { return window.localStorage; } catch { return undefined; } })();

function saved(key: string): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}
function save(key: string, value: string | null) {
  try {
    if (value === null) storage?.removeItem(key);
    else storage?.setItem(key, value);
  } catch { /* private mode */ }
}

let mode: Mode = (params.get("mode") ?? saved("omotenashi.mode")) === "counter" ? "counter" : "floor";
const apiBase = (params.get("api") ?? saved("omotenashi.api") ?? DEFAULT_API).replace(/\/$/, "");
const customerApiBase = trustedCustomerApiBase("omotenashi", apiBase, location.href);
const room = params.get("room") ?? saved("omotenashi.room") ?? undefined;
const iconsPref = saved("omotenashi.icons") !== "off";
const handsFreePref = saved("omotenashi.handsfree") === "on";

const coachPref = saved("omotenashi.coach");

let source: FloorSource = new SampleSource(mode, Date.now, "first-shift");
let state: State = { floor: source.floor(), ui: initialUi(mode, "sample", iconsPref, handsFreePref, coachPref !== "off") };
/** Push-to-talk (ring hold). */
const recorder = new PcmRecorder();
const silence = new SilenceGate();
/** Hands-free: the open room mic, cut into utterances by the same energy gate (shorter ceiling). */
const roomRecorder = new PcmRecorder();
const roomGate = new SilenceGate(undefined, 900, 350, 8_000);
let hardware: Awaited<ReturnType<typeof connectEven>> | undefined;
let customerSession: CustomerSession | undefined;
let normalRenderingPaused = false;
let sourceGeneration = 0;

const personalReader = createPersonalReader((hud) => {
  void hardware?.render(hud);
});
const readerAdapter = {
  open(pages: string[], title: string, controls: { next(): void; previous(): void; close(): void }) {
    normalRenderingPaused = true;
    personalReader.open(pages, title, controls);
  },
  setPage(index: number) { personalReader.setPage?.(index); },
  close() {
    personalReader.close();
    normalRenderingPaused = false;
    render();
  },
};

const el = {
  canvas: document.querySelector<HTMLCanvasElement>("#hud")!,
  link: document.querySelector<HTMLElement>("#link")!,
  host: document.querySelector<HTMLElement>("#host")!,
  venue: document.querySelector<HTMLElement>("#venue")!,
  say: document.querySelector<HTMLFormElement>("#say")!,
  sayInput: document.querySelector<HTMLInputElement>("#say-input")!,
  modes: document.querySelectorAll<HTMLButtonElement>("[data-mode]"),
  apiForm: document.querySelector<HTMLFormElement>("#api-form")!,
  apiInput: document.querySelector<HTMLInputElement>("#api-input")!,
  roomInput: document.querySelector<HTMLInputElement>("#room-input")!,
  queue: document.querySelector<HTMLOListElement>("#queue")!,
  listen: document.querySelector<HTMLButtonElement>("#listen")!,
  ear: document.querySelector<HTMLElement>("#ear")!,
  customerPanel: document.querySelector<HTMLElement>("#customer-panel")!,
};

const ctx = el.canvas.getContext("2d");

let painted = "";

function render() {
  const now = Date.now();
  const hud = hudFor(state, now);
  const signature = JSON.stringify(hud);
  if (signature !== painted) {
    if (ctx) paintHud(ctx, hud);
    painted = signature;
  }
  if (!normalRenderingPaused) void hardware?.render(hud);
  el.canvas.setAttribute("aria-label", hud.text.filter((box) => !box.capture && box.content).map((box) => box.content).join(" · "));
  el.link.dataset.state = state.ui.link;
  el.link.textContent = state.ui.link === "live" ? "Telegram configured" : state.ui.link === "cloud" ? "Cloud · No Telegram" : state.ui.link === "offline" ? "Offline: Practice" : "Practice";
  el.venue.textContent = `${state.floor.venue.name} · ${state.floor.venue.kind}`;
  el.modes.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.mode === state.floor.mode)));
  el.listen.setAttribute("aria-pressed", String(phoneListening));
  el.ear.textContent = phoneListening || state.ui.handsFree ? "Hands-free: notes and team messages" : "Hands-free off: hold to talk";
  // The queue in words, for the phone and for screen readers.
  el.queue.replaceChildren(...state.floor.alerts.slice(0, 6).map((alert) => {
    const item = document.createElement("li");
    item.dataset.priority = String(alert.priority);
    item.textContent = `${alert.table && state.floor.mode === "floor" ? `T${alert.table} ` : ""}${alert.text}`;
    return item;
  }));
}

function setFloor(floor: Floor) {
  state = floorChanged({ ...state, ui: { ...state.ui, link: source.link } }, floor);
  render();
}

function notify(text: string) {
  state = { ...state, ui: { ...state.ui, flash: { text, until: Date.now() + 4000 } } };
  render();
}

let sendingHandover = false;

async function run(commands: Command[]) {
  for (const command of commands) {
    switch (command.kind) {
      case "act":
        source.act(command.action, command.floor).catch((error) => {
          console.warn("[omotenashi] action not synced", error);
          notify("Could not sync. Check before retrying.");
        });
        break;
      case "mic":
        if (command.on) await startMic();
        else await stopMic(command.cancel === true);
        break;
      case "exit":
        void hardware?.exit();
        break;
      case "mode":
        await switchMode(command.mode);
        break;
      case "restart": {
        const floor = await source.restart();
        state = maybeInterrupt({ floor, ui: { ...initialUi(floor.mode, source.link, state.ui.icons, state.ui.handsFree, state.ui.coach), shown: [] } });
        break;
      }
      case "practice-undo":
        if (source instanceof SampleSource) source.replace(command.floor);
        break;
      case "handover":
        if (sendingHandover) break;
        sendingHandover = true;
        try {
          const result = await source.handover();
          notify(source instanceof SampleSource ? "Practice handover queued" : result.posted ? "Handover posted to Manager" : "Handover not posted to Telegram");
        } catch {
          notify("Handover not confirmed. Check Messages.");
        } finally {
          sendingHandover = false;
        }
        break;
      case "coach":
        save("omotenashi.coach", command.on ? "on" : "off");
        break;
      case "icons":
        save("omotenashi.icons", command.on ? null : "off");
        break;
      case "listen":
        save("omotenashi.handsfree", command.on ? "on" : "off");
        await setRoomMic(command.on);
        break;
    }
  }
}

async function switchMode(next: Mode) {
  if (sendingHandover) {
    notify("Wait for the handover to finish.");
    return;
  }
  if (state.ui.queue.length) {
    notify("Wait for queued notes or messages.");
    return;
  }
  ++voiceGeneration;
  if (micOpen) await stopMic(true);
  const floor = await source.setMode(next);
  mode = next;
  save("omotenashi.mode", next);
  state = maybeInterrupt({ floor, ui: { ...initialUi(next, state.ui.link, state.ui.icons, state.ui.handsFree, state.ui.coach), flash: state.ui.flash } });
  render();
}

function step(input: Input) {
  const result = handle(state, input, Date.now());
  state = result.state;
  render();
  void run(result.commands).then(render).catch(() => notify("Could not finish that action."));
}

// --- voice: push-to-talk (ring hold) and the hands-free room mic

let micOpen = false;
let roomOpen = false;
let voiceGeneration = 0;

async function startMic() {
  const generation = ++voiceGeneration;
  recorder.start();
  silence.reset();
  micOpen = true;
  // Drop partial room speech when a deliberate push-to-talk capture starts.
  roomRecorder.start();
  roomGate.reset();
  if (!hardware || roomOpen) return;
  const ok = await hardware.mic(true);
  if (ok === false && generation === voiceGeneration) {
    micOpen = false;
    recorder.stop();
    state = ambient(state, "", Date.now()).state;
    notify("Could not open the glasses mic.");
  }
}

async function stopMic(cancel = false) {
  const generation = cancel ? ++voiceGeneration : voiceGeneration;
  if (!micOpen) return;
  micOpen = false;
  const pcm = recorder.stop();
  const context = voiceContext(state);
  const modeAtRelease = state.floor.mode;
  if (!roomOpen) await hardware?.mic(false);
  if (cancel) return;
  const stillCurrent = () => state.ui.screen === "voice" && generation === voiceGeneration && modeAtRelease === state.floor.mode;
  try {
    const result = await source.voice(pcm, context);
    if (stillCurrent()) hear(result.text, context);
  } catch {
    if (stillCurrent()) {
      state = ambient(state, "", Date.now()).state;
      notify("Could not transcribe.");
    }
  }
}

/** Open or close the glasses mic for hands-free. The ring's push-to-talk still works either way. */
async function setRoomMic(on: boolean) {
  if (!hardware) return;
  if (on && !roomOpen) {
    roomOpen = (await hardware.mic(true)) !== false;
    roomRecorder.start();
    roomGate.reset();
  } else if (!on && roomOpen) {
    roomOpen = false;
    roomRecorder.stop();
    if (!micOpen) await hardware.mic(false);
  }
}

/** Keep at most one request and one waiting room utterance. Never log or show raw room speech. */
let transcribing = false;
let waiting: (() => Promise<void>) | undefined;

function hear(text: string, context = voiceContext(state)) {
  const wasRecording = state.ui.screen === "voice" && micOpen;
  const result = ambient(state, text, Date.now(), context);
  if (result.state === state && !result.commands.length) return;
  state = result.state;
  if (wasRecording && state.ui.screen !== "voice") void stopMic(true);
  render();
  if (result.commands.length) void run(result.commands).then(render).catch(() => notify("Could not finish that action."));
}

function onRoomAudio(pcm: Uint8Array) {
  roomRecorder.push(pcm);
  if (!roomGate.push(pcm)) return;
  const spoke = roomGate.speech;
  const segment = roomRecorder.stop();
  roomRecorder.start();
  roomGate.reset();
  if (spoke < 350 || state.ui.screen === "voice") return;
  const context = voiceContext(state);
  const modeAtCapture = state.floor.mode;
  const generation = voiceGeneration;
  const capturedAt = Date.now();
  const stillCurrent = () => roomOpen && state.ui.handsFree && state.ui.screen !== "voice"
    && modeAtCapture === state.floor.mode && generation === voiceGeneration;

  waiting = async () => {
    if (!stillCurrent() || Date.now() - capturedAt > 3_000) return;
    try {
      const result = await source.voice(segment, context, "room");
      if (result.text && stillCurrent()) {
        const output = ambient(state, result.text, Date.now(), context);
        if (output.state !== state || output.commands.length) {
          state = output.state;
          render();
          if (output.commands.length) await run(output.commands);
        }
      }
    } catch { /* Audio is transient; leave the ring and push-to-talk available. */ }
  };

  if (!transcribing) {
    transcribing = true;
    void (async () => {
      while (waiting) {
        const task = waiting;
        waiting = undefined;
        await task();
      }
      transcribing = false;
    })();
  }
}

function onInput(input: Input) {
  if (personalReader.active) {
    if (input.kind === "up" || input.kind === "down" || input.kind === "tap" || input.kind === "double") {
      personalReader.handle(input.kind);
      return;
    }
  }
  if (input.kind === "audio") {
    if (micOpen) {
      recorder.push(input.pcm);
      // Push-to-talk ends on release; silence is the safety net if the release never arrives.
      if (silence.push(input.pcm)) step({ kind: "hold", phase: "release" });
      return;
    }
    if (roomOpen && state.ui.handsFree) onRoomAudio(input.pcm);
    return;
  }
  step(input);
}

// The phone's own mic (Web Speech), for the browser preview and for trying hands-free without glasses.
type Recognition = {
  continuous: boolean; interimResults: boolean; lang: string;
  start(): void; stop(): void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
};
const SpeechRecognition = (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;
let phoneListening = false;
let recognition: Recognition | undefined;
el.listen.hidden = !SpeechRecognition;
el.listen.addEventListener("click", () => {
  if (!SpeechRecognition) return;
  if (phoneListening) {
    phoneListening = false;
    recognition?.stop();
    render();
    return;
  }
  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = false;
  recognition.lang = "en-US";
  recognition.onresult = (event) => {
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results[index];
      if (result?.isFinal) hear(result[0].transcript);
    }
  };
  recognition.onend = () => { if (phoneListening) recognition?.start(); };
  phoneListening = true;
  recognition.start();
  render();
});

// --- typed or Web Speech "voice" on the phone page and in the browser preview

el.say.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = el.sayInput.value.trim();
  if (!text) return;
  el.sayInput.value = "";
  hear(text);
});

el.modes.forEach((button) => button.addEventListener("click", () => {
  const next = button.dataset.mode === "counter" ? "counter" : "floor";
  if (next !== state.floor.mode) void switchMode(next).catch(() => notify("Could not change room."));
}));

el.apiInput.value = apiBase;
el.roomInput.value = room ?? "";
el.apiForm.addEventListener("submit", (event) => {
  event.preventDefault();
  save("omotenashi.api", el.apiInput.value.trim() || null);
  save("omotenashi.room", el.roomInput.value.trim() || null);
  location.reload();
});

// Keyboard in the browser preview: arrows = swipe, Enter = tap, Escape/Backspace = double tap, Space = hold.
let spaceDown = false;
window.addEventListener("keydown", (event) => {
  // Form controls and disclosures keep their native keyboard behavior. In particular,
  // Space while editing a training draft must not start the glasses microphone.
  if (event.target instanceof Element && event.target.closest('input, textarea, select, button, a, summary, [contenteditable="true"], [role="textbox"]')) return;
  if (personalReader.active) return;
  const map: Record<string, Input> = {
    ArrowUp: { kind: "up" }, ArrowDown: { kind: "down" }, Enter: { kind: "tap" }, Escape: { kind: "double" }, Backspace: { kind: "double" },
  };
  if (event.code === "Space") {
    event.preventDefault();
    if (!spaceDown) {
      spaceDown = true;
      step({ kind: "hold", phase: "start" });
    }
    return;
  }
  const input = map[event.key];
  if (input) {
    event.preventDefault();
    step(input);
  }
});
window.addEventListener("keyup", (event) => {
  if (event.code === "Space" && spaceDown) {
    spaceDown = false;
    step({ kind: "hold", phase: "release" });
  }
});

document.querySelectorAll<HTMLButtonElement>("[data-input]").forEach((button) => {
  const kind = button.dataset.input;
  if (kind === "hold") {
    button.addEventListener("pointerdown", () => step({ kind: "hold", phase: "start" }));
    button.addEventListener("pointerup", () => step({ kind: "hold", phase: "release" }));
    button.addEventListener("pointerleave", () => { if (state.ui.voice?.phase === "listening") step({ kind: "hold", phase: "release" }); });
    return;
  }
  button.addEventListener("click", () => step({ kind } as Input));
});

document.querySelectorAll<HTMLElement>("[data-icon]").forEach((node) => {
  const id = node.dataset.icon ?? "";
  if (isIconId(id)) node.innerHTML = iconSvg(id as IconId, Number(node.dataset.size ?? 20));
});

// --- clock: countdowns, flashes, the sample's script

setInterval(() => {
  const result = tickUi(state, Date.now());
  const changed = result.state !== state;
  state = result.state;
  if (changed || result.commands.length || state.ui.screen === "confirm") render();
  if (result.commands.length) void run(result.commands).then(render);
}, 500);

let sourceStarted = false;

/** Connect a paid customer venue without using the owner-only room-code/demo path. */
async function setCustomerTeam(session: CustomerSession | undefined) {
  const same = customerSession?.token === session?.token
    && customerSession?.workspaceId === session?.workspaceId
    && customerSession?.teamEnabled === session?.teamEnabled;
  customerSession = session;
  if (same) return;
  const generation = ++sourceGeneration;
  if (!session?.teamEnabled || !session.workspaceId || !apiBase) {
    if (source instanceof CloudSource) {
      source.stop();
      source = new SampleSource(mode, Date.now, "first-shift");
      state = maybeInterrupt({ floor: source.floor(), ui: initialUi(mode, source.link, state.ui.icons, state.ui.handsFree, state.ui.coach) });
      if (sourceStarted) source.start(setFloor);
      render();
    }
    return;
  }
  try {
    const next = await CloudSource.connect(customerApiBase, deviceId(storage), mode, undefined, { token: session.token, workspaceId: session.workspaceId });
    if (generation !== sourceGeneration) {
      next.stop();
      return;
    }
    source.stop();
    source = next;
    state = maybeInterrupt({ floor: source.floor(), ui: initialUi(mode, source.link, state.ui.icons, state.ui.handsFree, state.ui.coach) });
    if (sourceStarted) source.start(setFloor);
    render();
  } catch {
    if (generation === sourceGeneration) notify("Paid venue team is not connected. Practice remains available.");
  }
}

// Practice opens immediately; account setup is optional, and explicit account links reveal it.
const customerAccess = document.querySelector<HTMLDetailsElement>("#customer-access");
if (customerAccess && (new URLSearchParams(location.search).get("account") === "1" || saved(CUSTOMER_SESSION_KEY))) customerAccess.open = true;

mountCustomerPanel({
  container: el.customerPanel,
  apiBase: customerApiBase,
  product: "omotenashi",
  readerAdapter,
  onReadContent: () => ({
    pause: () => { normalRenderingPaused = true; },
    resume: () => { normalRenderingPaused = false; render(); },
  }),
  onSessionChange: (session) => { void setCustomerTeam(session); },
  onDictationStart: () => {
    phoneListening = false;
    recognition?.stop();
    render();
  },
});

async function boot() {
  // A signed-in customer never falls through to the owner/demo room-code path.
  if (apiBase && room && !saved(CUSTOMER_SESSION_KEY)) {
    const generation = sourceGeneration;
    try {
      const connected = await CloudSource.connect(apiBase, deviceId(storage), mode, room);
      if (generation !== sourceGeneration || customerSession || saved(CUSTOMER_SESSION_KEY)) connected.stop();
      else {
        source = connected;
        state = maybeInterrupt({ floor: source.floor(), ui: initialUi(mode, source.link, state.ui.icons, state.ui.handsFree, coachPref === "on") });
      }
    } catch (error) {
      console.info("[omotenashi] cloud unavailable, running Practice", error);
      if (generation === sourceGeneration && !customerSession) state = { ...state, ui: { ...state.ui, link: DEVICE_BUILD ? "sample" : "offline" } };
    }
  }
  sourceStarted = true;
  source.start(setFloor);
  state = maybeInterrupt(state);
  render();
}

void connectEven(() => hudFor(state, Date.now()), onInput, (message) => { el.host.textContent = message; }, { rasterize: rasterizeImage, wordsHud: () => hudFor({ ...state, ui: { ...state.ui, icons: false } }, Date.now()) })
  .then((connected) => {
    hardware = connected;
    if (personalReader.active && personalReader.session) void hardware.render(readerHud(personalReader.session));
    if (state.ui.handsFree) void setRoomMic(true);
    render();
  })
  .catch((error) => {
    console.info("[omotenashi] glasses host unavailable", error);
    el.host.textContent = "Browser preview · no glasses";
  });

render();
void boot();
