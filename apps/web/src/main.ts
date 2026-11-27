// The website: icons in the markup, and a simulator that runs the real glasses app (same state machine,
// same screen builder, same painter) on a sample service. "Use my mic" feeds the browser's speech
// recognition into the same hands-free router the glasses use.

import "./site.css";
import { ALLERGEN_NAME, ALLERGENS, TAG_NAME, type GuestTag, type Mode, type TableState } from "../../../shared/contract";
import { ALERT_ICON, ALLERGEN_ICON, STATE_ICON, STATE_NAME, TAG_ICON, iconSvg, isIconId, type IconId } from "../../../shared/icons";
import { routeUtterance } from "../../../shared/intents";
import type { Input } from "../../glasses/src/events";
import { hudFor } from "../../glasses/src/hud";
import { ambient, floorChanged, handle, heard, initialUi, maybeInterrupt, tickUi, voiceContext, type Command, type State } from "../../glasses/src/model";
import { paintHud } from "../../glasses/src/paint";
import { SampleSource } from "../../glasses/src/source";

// --- icons in the markup

function hydrate(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>("[data-icon]").forEach((node) => {
    const id = node.dataset.icon ?? "";
    if (isIconId(id) && !node.firstElementChild) node.innerHTML = iconSvg(id as IconId, Number(node.dataset.size ?? 20));
  });
}

function legend(list: string, items: [IconId, string][]) {
  const node = document.querySelector(list);
  if (!node) return;
  for (const [icon, name] of items) {
    const item = document.createElement("li");
    item.innerHTML = `${iconSvg(icon, 24)}<span>${name}</span>`;
    node.append(item);
  }
}

legend("#legend-allergens", ALLERGENS.map((id) => [ALLERGEN_ICON[id], ALLERGEN_NAME[id]]));
legend("#legend-states", (["open", "seated", "ordered", "eating", "check", "dirty"] as TableState[]).map((id) => [STATE_ICON[id], STATE_NAME[id]]));
legend("#legend-tags", (["vip", "regular", "birthday", "anniversary", "kid", "accessible", "first", "rush"] as GuestTag[]).map((id) => [TAG_ICON[id], TAG_NAME[id]]));
legend("#legend-alerts", [[ALERT_ICON.allergy, "Allergy clash"], [ALERT_ICON["food-up"], "Food is up"], [ALERT_ICON.request, "A guest wants you"], [ALERT_ICON["check-in"], "Not visited lately"], [ALERT_ICON.arriving, "Booking arriving"], [ALERT_ICON.out, "86: out tonight"]]);
hydrate();

// --- the simulator

const canvas = document.querySelector<HTMLCanvasElement>("#hud")!;
const ctx = canvas.getContext("2d")!;
ctx.scale(2, 2);
const ear = document.querySelector<HTMLElement>("#ear")!;
const chips = document.querySelector<HTMLElement>("#chips")!;

const PHRASES: Record<Mode, string[]> = {
  floor: ["yes", "table 7 needs a refill", "does the clam chowder have dairy?", "86 the pecan pie", "table 4 seat 1 no gluten", "undo", "the game was great last night"],
  counter: ["yes", "seat 6 done", "next we have Hokkaido scallop with sudachi", "I'm allergic to sesame actually", "does the uni have shellfish?", "cancel"],
};

let source = new SampleSource("floor");
let state: State = maybeInterrupt({ floor: source.floor(), ui: initialUi("floor", "sample") });

function render() {
  paintHud(ctx, hudFor(state, Date.now()));
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.mode === state.floor.mode)));
}

function renderChips() {
  chips.replaceChildren(...PHRASES[state.floor.mode].map((phrase) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.textContent = `"${phrase}"`;
    button.addEventListener("click", () => say(phrase));
    return button;
  }));
}

async function run(commands: Command[]) {
  for (const command of commands) {
    if (command.kind === "act") await source.act(command.action, command.floor);
    if (command.kind === "mode") await switchMode(command.mode);
    if (command.kind === "restart") await restart();
  }
}

async function switchMode(mode: Mode) {
  source.stop();
  source = new SampleSource(mode);
  source.start(onFloor);
  state = maybeInterrupt({ floor: source.floor(), ui: initialUi(mode, "sample", state.ui.icons) });
  renderChips();
  render();
}

async function restart() {
  await switchMode(state.floor.mode);
}

function onFloor(floor: State["floor"]) {
  state = floorChanged(state, floor);
  render();
}

function step(input: Input) {
  const result = handle(state, input, Date.now());
  state = result.state;
  render();
  void run(result.commands).then(render);
}

function say(text: string) {
  const routed = routeUtterance(text, state.floor, voiceContext(state));
  if (routed.kind === "ignore") {
    ear.textContent = `Ignored (small talk): "${text}"`;
    // A typed or tapped phrase that is clearly not for the app still shows that it was dropped.
    if (/^(omo|hey omo)\b/i.test(text)) state = heard(state, text, Date.now());
    render();
    return;
  }
  const result = ambient(state, text, Date.now(), routed);
  state = result.state;
  ear.textContent = `Acted on (${routed.kind}): "${text}"`;
  render();
  void run(result.commands).then(render);
}

document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((button) => button.addEventListener("click", () => {
  const mode = button.dataset.mode === "counter" ? "counter" : "floor";
  if (mode !== state.floor.mode) void switchMode(mode);
}));
document.querySelectorAll<HTMLButtonElement>("[data-input]").forEach((button) => button.addEventListener("click", () => step({ kind: button.dataset.input } as Input)));
document.querySelector("#restart")?.addEventListener("click", () => void restart());
document.querySelector<HTMLFormElement>("#say-form")!.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.querySelector<HTMLInputElement>("#say-input")!;
  if (input.value.trim()) say(input.value.trim());
  input.value = "";
});
canvas.addEventListener("click", () => step({ kind: "tap" }));
window.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement) return;
  const map: Record<string, Input> = { ArrowUp: { kind: "up" }, ArrowDown: { kind: "down" }, Enter: { kind: "tap" }, Escape: { kind: "double" } };
  const input = map[event.key];
  if (!input) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.bottom < 0 || rect.top > window.innerHeight) return; // only while the simulator is on screen
  event.preventDefault();
  step(input);
});

// Browser speech recognition, continuous: the hands-free mic.
type Recognition = {
  continuous: boolean; interimResults: boolean; lang: string; start(): void; stop(): void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: ((event: { error: string }) => void) | null;
};
const Speech = (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;
const mic = document.querySelector<HTMLButtonElement>("#mic")!;
const micLabel = document.querySelector<HTMLElement>("#mic-label")!;
let listening = false;
let recognition: Recognition | undefined;
if (!Speech) {
  mic.disabled = true;
  micLabel.textContent = "Mic needs Chrome or Safari";
}
mic.addEventListener("click", () => {
  if (!Speech) return;
  if (listening) {
    listening = false;
    recognition?.stop();
  } else {
    recognition = new Speech();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = "en-US";
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index];
        if (result?.isFinal) say(result[0].transcript.trim());
      }
    };
    recognition.onerror = (event) => { ear.textContent = `Mic: ${event.error}`; };
    recognition.onend = () => { if (listening) recognition?.start(); };
    recognition.start();
    listening = true;
  }
  mic.setAttribute("aria-pressed", String(listening));
  micLabel.textContent = listening ? "Listening. Speak." : "Use my mic";
});

setInterval(() => {
  const result = tickUi(state, Date.now());
  const changed = result.state !== state;
  state = result.state;
  if (changed || state.ui.screen === "confirm") render();
  if (result.commands.length) void run(result.commands).then(render);
}, 500);

source.start(onFloor);
renderChips();
const fontsReady = (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
void fontsReady?.then(render);
render();
