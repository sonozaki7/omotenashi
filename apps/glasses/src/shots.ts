// Dev-only: paints every screen with the real renderer, for screenshots (scripts/shots.mjs) and review.
import { apply, refresh } from "../../../shared/engine";
import { counterFloor, dinerFloor } from "../../../shared/sample";
import { hudFor } from "./hud";
import { ambient, floorChanged, heard, initialUi, type State } from "./model";
import { paintHud } from "./paint";

const T0 = Date.UTC(2026, 10, 28, 23, 42);
const d: State = { floor: refresh(dinerFloor(T0), T0), ui: initialUi("floor", "sample") };
const cFloor = refresh(counterFloor(T0), T0);
const c: State = { floor: cFloor, ui: { ...initialUi("counter", "sample"), shown: cFloor.alerts.filter((a) => a.priority === 4).map((a) => a.id) } };
const clash = floorChanged(d, apply(d.floor, { type: "order", table: "4", seat: 2, dish: "chowder" }, T0).floor);
const counterAlert = floorChanged({ ...c, ui: { ...c.ui, shown: [] } }, c.floor);

const shots: [string, State][] = [
  ["floor-now", d],
  ["floor-allergy", clash],
  ["floor-table", { ...d, ui: { ...d.ui, screen: "table", table: "4", cursor: 0 } }],
  ["floor-confirm", ambient(d, "table four wants the check", T0).state],
  ["floor-answer", heard(d, "does the clam chowder have dairy", T0)],
  ["counter-now", { ...c, ui: { ...c.ui, seatCursor: 2 } }],
  ["counter-allergy", counterAlert],
  ["counter-guest", ambient({ ...c, ui: { ...c.ui, seatCursor: 6 } }, "oh I'm allergic to sesame actually", T0).state],
  ["counter-callout", ambient({ ...c, floor: apply(apply(c.floor, { type: "seat-done", seat: 3 }, T0).floor, { type: "seat-done", seat: 6 }, T0).floor, ui: { ...c.ui, seatCursor: 8 } }, "next we have Hokkaido scallop with sudachi", T0).state],
  ["voice", { ...d, ui: { ...d.ui, handsFree: false, screen: "voice", back: "now", voice: { phase: "listening", startedAt: T0 } } }],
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
