// Dev only: real card layouts and representative Practice snapshots, deterministic for review.
import { apply, refresh } from "../../../shared/engine";
import { counterFloor, dinerFloor } from "../../../shared/sample";
import { hudFor } from "./hud";
import { ambient, entries, floorChanged, handle, initialUi, type State } from "./model";
import { paintHud } from "./paint";

const T0 = Date.UTC(2026, 10, 28, 23, 42);
const d: State = { floor: refresh(dinerFloor(T0), T0), ui: initialUi("floor", "sample") };
const cFloor = refresh(counterFloor(T0), T0);
const c: State = { floor: cFloor, ui: { ...initialUi("counter", "sample"), shown: cFloor.alerts.filter((alert) => alert.priority === 4).map((alert) => alert.id) } };
const clash = floorChanged(d, apply(d.floor, { type: "order", table: "4", seat: 2, dish: "chowder" }, T0).floor);
const counterAlert = floorChanged({ ...c, ui: { ...c.ui, shown: [] } }, c.floor);
const focus = (state: State, pattern: RegExp): State => {
  const cursor = entries(state).findIndex((row) => pattern.test(row.label));
  if (cursor < 0) throw new Error(`Missing ${pattern} on ${state.ui.screen}`);
  return { ...state, ui: { ...state.ui, cursor } };
};
const open = (state: State, pattern: RegExp) => handle(focus(state, pattern), { kind: "tap" }, T0).state;
const coach = open(c, /^Coach$/);
let chatFloor = apply(c.floor, { type: "inbox", channel: "kitchen", text: "Uni tray 2 arrives 8:15", from: "Ken" }, T0 - 120_000).floor;
chatFloor = apply(chatFloor, { type: "inbox", channel: "manager", text: "Walk-in for 2 at 8:30, can we fit them?", from: "Aya" }, T0 - 60_000).floor;
chatFloor = apply(chatFloor, { type: "message", channel: "sake", text: "Please pour Juyondai for seat 4" }, T0 - 30_000).floor;
chatFloor = apply(chatFloor, { type: "message-status", id: chatFloor.messages[0]!.id, status: "seen" }, T0).floor;
const chat = open({ ...c, floor: chatFloor }, /^Messages/);
const guest = open(c, /^S3 /);
let noteFloor = apply(c.floor, { type: "note", text: "Reorder nori before tomorrow" }, T0 - 60_000).floor;
noteFloor = apply(noteFloor, { type: "note", table: "counter", seat: 3, text: "Prefers less rice" }, T0).floor;
const dinerTable = open(d, /^Table 4$/);
const dish = open(open(d, /^Menu$/), /^Clam chowder$/);

const shots: [string, State][] = [
  ["counter-now", focus(c, /^Next:/)],
  ["counter-course", open(c, /^Next:/)],
  ["counter-guest", guest],
  ["counter-allergy", counterAlert],
  ["messages", focus(chat, /^Manager/)],
  ["message-confirm", ambient(c, "tell the back two more uni for seat five", T0).state],
  ["note-confirm", ambient(guest, "note prefers less rice", T0).state],
  ["notes", focus(open({ ...c, floor: noteFloor }, /^Notes$/), /^Seat 3/)],
  ["coach-steps", open(coach, /^Omakase steps$/)],
  ["coach-glossary", { ...open(coach, /^Glossary$/), ui: { ...open(coach, /^Glossary$/).ui, index: 8 } }],
  ["floor-now", d],
  ["floor-table", dinerTable],
  ["floor-dish", dish],
  ["floor-allergy", clash],
  ["floor-words", { ...d, ui: { ...d.ui, icons: false } }],
];

const root = document.querySelector("#shots")!;
for (const [name, state] of shots) {
  const figure = document.createElement("figure");
  const canvas = document.createElement("canvas");
  canvas.width = 576;
  canvas.height = 288;
  canvas.id = name;
  const caption = document.createElement("figcaption");
  caption.textContent = name;
  figure.append(canvas, caption);
  root.append(figure);
  paintHud(canvas.getContext("2d")!, hudFor(state, T0 + 400));
}
document.body.dataset.ready = "1";
