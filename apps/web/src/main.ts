// The website: icons in the markup, and a simulator that runs the real glasses app (same state machine,
// same screen builder, same painter) on a fictional practice service.

import "./site.css";
import { wireBrowserSpeech } from "./browser-speech";
import { ALLERGEN_NAME, ALLERGENS, TAG_NAME, type GuestTag, type Mode, type TableState } from "../../../shared/contract";
import { ALERT_ICON, ALLERGEN_ICON, STATE_ICON, STATE_NAME, TAG_ICON, iconSvg, isIconId, type IconId } from "../../../shared/icons";
import { routeUtterance } from "../../../shared/intents";
import type { Input } from "../../glasses/src/events";
import { hudFor } from "../../glasses/src/hud";
import { ambient, floorChanged, handle, initialUi, maybeInterrupt, tickUi, voiceContext, type Command, type State } from "../../glasses/src/model";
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
legend("#legend-states", (["open", "seated", "ordered", "eating", "check", "paid", "dirty"] as TableState[]).map((id) => [STATE_ICON[id], STATE_NAME[id]]));
legend("#legend-tags", (["vip", "regular", "birthday", "anniversary", "kid", "accessible", "first", "rush"] as GuestTag[]).map((id) => [TAG_ICON[id], TAG_NAME[id]]));
legend("#legend-alerts", [[ALERT_ICON.allergy, "Allergy conflict"], [ALERT_ICON["food-up"], "Food is up"], [ALERT_ICON.request, "A guest wants you"], [ALERT_ICON["check-in"], "Not visited lately"], [ALERT_ICON.arriving, "Booking arriving"], [ALERT_ICON.out, "86: out tonight"]]);
hydrate();

// --- the simulator

const canvas = document.querySelector<HTMLCanvasElement>("#hud-canvas")!;
const ctx = canvas.getContext("2d")!;
ctx.scale(2, 2);
const ear = document.querySelector<HTMLElement>("#ear")!;
const example = document.querySelector<HTMLSelectElement>("#example")!;
const coach = document.querySelector<HTMLButtonElement>("#coach")!;
const readout = document.querySelector<HTMLElement>("#hud-readout")!;

const PHRASES: Record<Mode, string[]> = {
  counter: ["note seat 3 prefers less rice", "tell the back two more uni for seat 5", "message the manager walk-in for two at 8:30?", "cancel", "undo"],
  floor: ["note table 4 seat 3 prefers less rice", "tell the back table 4 is ready", "message the manager walk-in for two at 8:30?", "cancel", "undo"],
};

let source = new SampleSource("counter");
let state: State = maybeInterrupt({ floor: source.floor(), ui: initialUi("counter", "sample", true, true, false) });

function render(announce = false) {
  coach.setAttribute("aria-pressed", String(state.ui.coach));
  document.querySelector<HTMLButtonElement>("#cancel-message")!.hidden = !state.ui.pending;
  document.querySelector<HTMLButtonElement>("#undo-message")!.hidden = !state.ui.undo;
  const hud = hudFor(state, Date.now());
  paintHud(ctx, hud);
  const summary = hud.text.map((box) => box.content.trim()).filter(Boolean).join(" · ");
  const label = summary || "Practice service display";
  if (canvas.getAttribute("aria-label") !== label) canvas.setAttribute("aria-label", label);
  if (announce && readout.textContent !== label) readout.textContent = label;
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.mode === state.floor.mode)));
}

function renderChips() {
  const placeholder = new Option("Choose a note or message…", "");
  const labels = ["Remember a guest preference", "Ask the back kitchen", "Message the manager"];
  example.replaceChildren(placeholder, ...PHRASES[state.floor.mode].slice(0, 3).map((phrase, i) => new Option(labels[i], phrase)));
}

example.addEventListener("change", () => {
  if (example.value) say(example.value);
  example.value = "";
});
for (const action of ["cancel", "undo"]) document.querySelector(`#${action}-message`)!.addEventListener("click", () => {
  say(action);
  document.querySelector<HTMLInputElement>("#say-input")!.focus();
});

async function run(commands: Command[]) {
  for (const command of commands) {
    if (command.kind === "act") await source.act(command.action, command.floor);
    if (command.kind === "mode") await switchMode(command.mode);
    if (command.kind === "restart") await restart();
    if (command.kind === "practice-undo") source.replace(command.floor);
    if (command.kind === "handover") {
      const current = source;
      try {
        await current.handover();
        if (source === current) ear.textContent = "Handover added to practice messages. Nothing was sent to Telegram.";
      } catch {
        if (source === current) ear.textContent = "Couldn’t add the practice handover.";
      }
    }
  }
}

async function switchMode(mode: Mode) {
  source.stop();
  source = new SampleSource(mode);
  source.start(onFloor);
  state = maybeInterrupt({ floor: source.floor(), ui: initialUi(mode, "sample", state.ui.icons, state.ui.handsFree, state.ui.coach) });
  ear.textContent = "Fictional service. Nothing is sent to Telegram.";
  renderChips();
  render(true);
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
  render(true);
  void run(result.commands).then(() => render());
}

function say(text: string) {
  const routed = routeUtterance(text, state.floor, voiceContext(state));
  if (routed.kind === "ignore") {
    ear.textContent = state.ui.pending ? "Preview still open. Say or tap Cancel to stop it." : "Ignored. Try a note or address a team.";
    return;
  }
  const result = ambient(state, text, Date.now());
  const preview = result.state.ui.screen === "confirm";
  ear.textContent = preview
    ? "Preview on the display. Say or tap Cancel to stop it."
    : result.state.ui.flash !== state.ui.flash ? result.state.ui.flash?.text ?? "" : "No pending change.";
  state = result.state;
  render();
  void run(result.commands).then(() => render());
}

document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((button) => button.addEventListener("click", () => {
  const mode = button.dataset.mode === "counter" ? "counter" : "floor";
  if (mode !== state.floor.mode) void switchMode(mode);
}));
document.querySelectorAll<HTMLButtonElement>("[data-input]").forEach((button) => button.addEventListener("click", () => step({ kind: button.dataset.input } as Input)));
document.querySelector("#restart")?.addEventListener("click", () => void restart());
coach.addEventListener("click", () => {
  const enabled = !state.ui.coach;
  state = { ...state, ui: { ...state.ui, coach: enabled } };
  if (!enabled) {
    while (state.ui.screen === "coach" || state.ui.screen === "coach-card") {
      const result = handle(state, { kind: "double" }, Date.now());
      if (result.state === state) break;
      state = result.state;
    }
  }
  state = floorChanged(state, state.floor);
  ear.textContent = enabled ? "Coach is on. Check a card for tips, or open Coach from the service list." : "Coach is off.";
  render();
});
document.querySelector<HTMLFormElement>("#say-form")!.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.querySelector<HTMLInputElement>("#say-input")!;
  if (input.value.trim()) say(input.value.trim());
  input.value = "";
});
canvas.addEventListener("click", () => step({ kind: "tap" }));
document.querySelector("#lens")!.addEventListener("keydown", (event) => {
  const keyboard = event as KeyboardEvent;
  const map: Record<string, Input> = { ArrowUp: { kind: "up" }, ArrowDown: { kind: "down" }, Enter: { kind: "tap" }, Escape: { kind: "double" } };
  const input = map[keyboard.key];
  if (!input || keyboard.altKey || keyboard.ctrlKey || keyboard.metaKey) return;
  event.preventDefault();
  step(input);
});

wireBrowserSpeech(say, ear);

setInterval(() => {
  const result = tickUi(state, Date.now());
  const changed = result.state !== state;
  if (state.ui.pending && !result.state.ui.pending) ear.textContent = result.state.ui.flash?.text ?? "Preview finished.";
  state = result.state;
  if (changed || state.ui.screen === "confirm") render();
  if (result.commands.length) void run(result.commands).then(() => render());
}, 500);

source.start(onFloor);
renderChips();
void document.fonts.load("500 16px Inter").then(() => render());
render();
