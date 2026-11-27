// The app shell: one state machine (model.ts), one screen builder (hud.ts), three outputs (the glasses
// through Even Hub, the phone mirror canvas, and the words on the phone page), two floor sources.

import "./style.css";
import type { Floor, Mode } from "../../../shared/contract";
import { iconSvg, isIconId, type IconId } from "../../../shared/icons";
import { connectEven } from "./even";
import type { Input } from "./events";
import { hudFor } from "./hud";
import { routeUtterance } from "../../../shared/intents";
import {
  ambient,
  floorChanged,
  handle,
  heard,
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
const room = params.get("room") ?? saved("omotenashi.room") ?? undefined;
const iconsPref = saved("omotenashi.icons") !== "off";
const handsFreePref = saved("omotenashi.handsfree") !== "off";

let source: FloorSource = new SampleSource(mode);
let state: State = { floor: source.floor(), ui: initialUi(mode, "sample", iconsPref, handsFreePref) };
/** Push-to-talk (ring hold). */
const recorder = new PcmRecorder();
const silence = new SilenceGate();
/** Hands-free: the open room mic, cut into utterances by the same energy gate (shorter ceiling). */
const roomRecorder = new PcmRecorder();
const roomGate = new SilenceGate(undefined, 900, 350, 8_000);
let hardware: Awaited<ReturnType<typeof connectEven>> | undefined;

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
};

const ctx = el.canvas.getContext("2d");

function render() {
  const now = Date.now();
  const hud = hudFor(state, now);
  if (ctx) paintHud(ctx, hud);
  void hardware?.render(hud);
  el.link.dataset.state = state.ui.link;
  el.link.textContent = state.ui.link === "live" ? "Live" : state.ui.link === "offline" ? "Offline: sample" : "Sample service";
  el.venue.textContent = `${state.floor.venue.name} · ${state.floor.venue.kind}`;
  el.modes.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.mode === state.floor.mode)));
  el.listen.setAttribute("aria-pressed", String(phoneListening));
  const ear = state.ui.lastHeard;
  el.ear.textContent = ear ? `${ear.used ? "Acted on" : "Ignored"}: "${ear.text}"` : state.ui.handsFree ? "Hands-free: listening for staff phrases" : "Hands-free off: hold to talk";
  // The queue in words, for the phone and for screen readers.
  el.queue.replaceChildren(...state.floor.alerts.slice(0, 6).map((alert) => {
    const item = document.createElement("li");
    item.dataset.priority = String(alert.priority);
    item.textContent = `${alert.table && state.floor.mode === "floor" ? `T${alert.table} ` : ""}${alert.text}`;
    return item;
  }));
}

function setFloor(floor: Floor) {
  state = floorChanged(state, floor);
  render();
}

async function run(commands: Command[]) {
  for (const command of commands) {
    switch (command.kind) {
      case "act":
        source.act(command.action, command.floor).catch((error) => {
          console.warn("[omotenashi] action not synced", error);
          state = { ...state, ui: { ...state.ui, flash: { text: "Not synced: kept on glasses", until: Date.now() + 4000 } } };
          render();
        });
        break;
      case "mic":
        if (command.on) await startMic();
        else await stopMic();
        break;
      case "exit":
        void hardware?.exit();
        break;
      case "mode":
        await switchMode(command.mode);
        break;
      case "restart": {
        const floor = await source.restart();
        state = maybeInterrupt({ floor, ui: { ...initialUi(floor.mode, source.link, state.ui.icons, state.ui.handsFree), shown: [] } });
        break;
      }
      case "icons":
        save("omotenashi.icons", command.on ? null : "off");
        break;
      case "listen":
        save("omotenashi.handsfree", command.on ? null : "off");
        await setRoomMic(command.on);
        break;
    }
  }
}

async function switchMode(next: Mode) {
  mode = next;
  save("omotenashi.mode", next === "counter" ? "counter" : null);
  const floor = await source.setMode(next);
  state = maybeInterrupt({ floor, ui: { ...initialUi(next, source.link, state.ui.icons, state.ui.handsFree), flash: state.ui.flash } });
  render();
}

function step(input: Input) {
  const result = handle(state, input, Date.now());
  state = result.state;
  render();
  void run(result.commands).then(render);
}

// --- voice: push-to-talk (ring hold) and the hands-free room mic

let micOpen = false;
let roomOpen = false;

async function startMic() {
  recorder.start();
  silence.reset();
  micOpen = true;
  if (!hardware || roomOpen) return; // Browser preview: the sample "hears" a scripted phrase on release.
  const ok = await hardware.mic(true);
  if (ok === false) {
    micOpen = false;
    recorder.stop();
    state = heard(state, "", Date.now());
    render();
  }
}

async function stopMic() {
  if (!micOpen) return;
  micOpen = false;
  if (!roomOpen) await hardware?.mic(false);
  const pcm = recorder.stop();
  try {
    const result = await source.voice(pcm, voiceContext(state));
    if (state.ui.screen !== "voice") return; // cancelled meanwhile
    state = heard(state, result.text, Date.now(), result.intent ?? undefined);
  } catch (error) {
    console.warn("[omotenashi] voice", error);
    state = heard(state, "", Date.now());
  }
  render();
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

/** Utterances are transcribed one at a time, in order. Audio is never kept after its transcript. */
let transcribing: Promise<void> = Promise.resolve();

function hearRoom(text: string) {
  const result = ambient(state, text, Date.now());
  state = result.state;
  render();
  if (result.commands.length) void run(result.commands).then(render);
}

function onRoomAudio(pcm: Uint8Array) {
  roomRecorder.push(pcm);
  if (!roomGate.push(pcm)) return;
  const spoke = roomGate.speech;
  const segment = roomRecorder.stop();
  roomRecorder.start();
  roomGate.reset();
  if (spoke < 350) return;
  transcribing = transcribing.then(async () => {
    try {
      const result = await source.voice(segment, voiceContext(state), "room");
      if (result.text) hearRoom(result.text);
    } catch (error) {
      console.warn("[omotenashi] room voice", error);
    }
  });
}

function onInput(input: Input) {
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
      if (result?.isFinal) hearRoom(result[0].transcript);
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
  // Typed words go through the same router as the room mic; anything it would ignore is taken as an
  // explicit note instead (you typed it on purpose).
  if (routeUtterance(text, state.floor, voiceContext(state)).kind !== "ignore") {
    hearRoom(text);
    return;
  }
  state = { ...state, ui: { ...state.ui, back: state.ui.screen === "voice" ? state.ui.back : state.ui.screen } };
  state = heard(state, text, Date.now());
  render();
});

el.modes.forEach((button) => button.addEventListener("click", () => {
  const next = button.dataset.mode === "counter" ? "counter" : "floor";
  if (next !== state.floor.mode) void switchMode(next);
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
  if (event.target instanceof HTMLInputElement) return;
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

async function boot() {
  if (apiBase) {
    try {
      source = await CloudSource.connect(apiBase, deviceId(storage), mode, room);
      state = maybeInterrupt({ floor: source.floor(), ui: initialUi(mode, "live", state.ui.icons, state.ui.handsFree) });
    } catch (error) {
      console.info("[omotenashi] cloud unavailable, running the sample", error);
      state = { ...state, ui: { ...state.ui, link: DEVICE_BUILD ? "sample" : "offline" } };
    }
  }
  source.start(setFloor);
  state = maybeInterrupt(state);
  render();
}

void connectEven(() => hudFor(state, Date.now()), onInput, (message) => { el.host.textContent = message; }, { rasterize: rasterizeImage })
  .then((connected) => {
    hardware = connected;
    if (state.ui.handsFree) void setRoomMic(true);
    render();
  })
  .catch((error) => {
    console.info("[omotenashi] glasses host unavailable", error);
    el.host.textContent = "Browser preview · no glasses";
  });

render();
void boot();
