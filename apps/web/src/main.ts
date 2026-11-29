// The website: icons in the markup, and a simulator that runs the real glasses app (same state machine,
// same screen builder, same painter) on a fictional practice service.

import "./site.css";
import { DEMO } from "../../../shared/demo";
import { wireBrowserSpeech } from "./browser-speech";
import { ALLERGEN_NAME, ALLERGENS, TAG_NAME, type GuestTag, type Mode, type TableState } from "../../../shared/contract";
import { ALERT_ICON, ALLERGEN_ICON, STATE_ICON, STATE_NAME, TAG_ICON, iconSvg, isIconId, type IconId } from "../../../shared/icons";
import { routeUtterance } from "../../../shared/intents";
import type { Input } from "../../glasses/src/events";
import { hudFor } from "../../glasses/src/hud";
import { ambient, entries, floorChanged, handle, initialUi, maybeInterrupt, tickUi, voiceContext, type Command, type State } from "../../glasses/src/model";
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
  floor: ["note table 4 seat 2 prefers dressing on the side", "tell the kitchen table 4 seat 2 asks about dairy in tomato soup", "message the manager can you help at table 4?", "cancel", "undo"],
};

type Variation = typeof DEMO.variations[number]["id"];
let variation: Variation = "first-shift";
const variationSelect = document.querySelector<HTMLSelectElement>("#variation")!;
variationSelect.replaceChildren(...DEMO.variations.map((v) => new Option(v.title, v.id)));
let source = new SampleSource("floor", Date.now, variation);
let state: State = maybeInterrupt({ floor: source.floor(), ui: initialUi("floor", "sample", true, true, true) });

// Start at the scenario's table using the same navigation as the ring, without opening it.
function focusScenarioCursor() {
  if (state.ui.screen !== "now") return;
  const focus = variation === "regular" ? "2" : variation === "walk-in" ? "3" : DEMO.focusTable;
  const index = entries(state).findIndex((entry) => entry.label === `Table ${focus}` || entry.label.startsWith(`Table ${focus} `));
  for (let i = 0; index >= 0 && i < 100 && state.ui.cursor !== index; i++) {
    state = handle(state, { kind: state.ui.cursor < index ? "down" : "up" }, Date.now()).state;
  }
}
focusScenarioCursor();

function render(announce = false) {
  const scenario = DEMO.variations.find((v) => v.id === variation)!;
  document.querySelector("#scenario-detail")!.textContent = scenario.detail;
  const map = document.querySelector(".table-map")!;
  map.replaceChildren(...state.floor.tables.map((table) => {
    const li = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = `Table ${table.label}`;
    const party = document.createElement("span");
    party.textContent = table.party || (table.seats.length ? "Guests" : "No party");
    const status = document.createElement("small");
    const count = table.seats.length;
    status.textContent = `${STATE_NAME[table.state]} · ${count} ${count === 1 ? "guest" : "guests"}`;
    li.append(title, party, status);
    if (state.ui.table === table.id) { li.className = "selected"; li.setAttribute("aria-current", "true"); }
    return li;
  }));
  const highlighted = state.ui.screen === "now" ? entries(state)[state.ui.cursor]?.label.match(/^Table (\S+)/)?.[1] : undefined;
  document.querySelector("#selection")!.textContent = state.ui.table ? `Display selection: table ${state.ui.table}${state.ui.seat ? `, seat ${state.ui.seat}` : ""}.` : highlighted ? `Display highlighting table ${highlighted}. Tap to open.` : "No table selected on the display.";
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
  source = mode === "floor" ? new SampleSource(mode, Date.now, variation) : new SampleSource(mode);
  source.start(onFloor);
  state = maybeInterrupt({ floor: source.floor(), ui: initialUi(mode, "sample", state.ui.icons, state.ui.handsFree, state.ui.coach) });
  if (mode === "floor") focusScenarioCursor();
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


variationSelect.addEventListener("change", () => {
  variation = variationSelect.value as Variation;
  void switchMode("floor");
});
// Guided links use the same ring inputs and model navigation as the display.
document.querySelectorAll<HTMLButtonElement>("[data-guide]").forEach((button) => button.addEventListener("click", () => {
  for (let i = 0; i < 20 && state.ui.screen !== "now"; i++) step({ kind: "double" });
  if (state.ui.screen !== "now") return;
  const focus = variation === "regular" ? "2" : variation === "walk-in" ? "3" : "4";
  const choose = (label: string) => {
    const index = entries(state).findIndex((entry) => entry.label === label || entry.label.startsWith(label + " "));
    if (index < 0) return false;
    for (let i = 0; i < 100 && state.ui.cursor !== index; i++) step({ kind: state.ui.cursor < index ? "down" : "up" });
    step({ kind: "tap" });
    return true;
  };
  const target = button.dataset.guide;
  if (target === "messages" || target === "notes") choose(target === "messages" ? "Messages" : "Notes");
  else if (choose(`Table ${focus}`)) {
    if (target === "guest" && choose("Guests")) choose(variation === "regular" || variation === "walk-in" ? "S1" : "S2");
    if (target === "dish") choose("Add order");
  }
}));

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

// Presentation only: gentle reveals, the dressing sliding to the side, and a noren that sways when touched.
// Everything is visible without JavaScript, and nothing moves with reduced motion.
const still = window.matchMedia("(prefers-reduced-motion: reduce)");

if (!still.matches && "IntersectionObserver" in window) {
  const onSight = (selector: string, hidden: string, shown: string, threshold: number) => {
    const observer = new IntersectionObserver((seen) => {
      for (const entry of seen) if (entry.isIntersecting) {
        if (shown) entry.target.classList.add(shown);
        else entry.target.classList.remove(hidden);
        observer.unobserve(entry.target);
      }
    }, { threshold });
    document.querySelectorAll(selector).forEach((node) => {
      node.classList.add(hidden);
      observer.observe(node);
    });
    still.addEventListener("change", () => {
      if (!still.matches) return;
      document.querySelectorAll(selector).forEach((node) => node.classList.remove(hidden));
      observer.disconnect();
    });
  };
  onSight(".section-heading, .moment, .proof, .plan, .install > *", "reveal", "is-visible", 0.12);
  onSight(".table-art", "is-waiting", "", 0.6);
}

const noren = document.querySelector<HTMLElement>(".noren");
if (noren && !still.matches) {
  // Each cloth is a damped pendulum. It starts with a breeze, comes to rest, and the loop stops.
  const cloths = [...noren.querySelectorAll<HTMLElement>(".noren-panel")].map((node, i) => ({ node, angle: 0, speed: i === 1 ? -5 : 6 }));
  let frame = 0;
  let last = 0;
  const swing = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    let moving = false;
    for (const cloth of cloths) {
      cloth.speed += (-16 * cloth.angle - 2.2 * cloth.speed) * dt;
      cloth.angle = Math.max(-5, Math.min(5, cloth.angle + cloth.speed * dt));
      if (Math.abs(cloth.angle) > 0.02 || Math.abs(cloth.speed) > 0.08) moving = true;
    }
    const keep = moving && !still.matches;
    for (const cloth of cloths) {
      if (!keep) cloth.angle = cloth.speed = 0;
      cloth.node.style.setProperty("--sway", `${cloth.angle.toFixed(3)}deg`);
    }
    frame = keep ? requestAnimationFrame(swing) : 0;
  };
  const wake = () => {
    if (frame || still.matches) return;
    last = performance.now();
    frame = requestAnimationFrame(swing);
  };
  noren.addEventListener("pointermove", (event) => {
    const push = Math.max(-18, Math.min(18, event.movementX)) * -0.45;
    for (const cloth of cloths) {
      const box = cloth.node.getBoundingClientRect();
      if (event.clientX > box.left && event.clientX < box.right && event.clientY < box.bottom) cloth.speed += push;
    }
    wake();
  });
  wake();
}
