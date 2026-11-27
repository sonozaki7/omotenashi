import { strict as assert } from "node:assert";
import { test } from "node:test";
import { validateEvenHubPageContainer } from "@evenrealities/even_hub_sdk";
import { apply, refresh } from "../../../shared/engine";
import { counterFloor, dinerFloor } from "../../../shared/sample";
import { createLayout, shapeOf, wordsOnly } from "../src/even";
import { H, IMAGE_MAX_H, IMAGE_MAX_W, IMAGE_MIN, MAX_IMAGES, MAX_TEXT, W, hudFor, type Hud } from "../src/hud";
import { handle, heard, initialUi, type State } from "../src/model";

const T0 = Date.UTC(2026, 10, 28, 23, 42);

function diner(): State {
  return { floor: refresh(dinerFloor(T0), T0), ui: initialUi("floor", "sample") };
}
function counter(): State {
  return { floor: refresh(counterFloor(T0), T0), ui: initialUi("counter", "sample") };
}

/** Every screen the app can show, with icons on and off. */
function everyScreen(): [string, Hud][] {
  const out: [string, Hud][] = [];
  const add = (name: string, state: State) => {
    out.push([`${name}`, hudFor(state, T0)]);
    out.push([`${name} words`, hudFor({ ...state, ui: { ...state.ui, icons: false } }, T0)]);
  };
  const d = diner();
  add("now", d);
  add("now scrolled", { ...d, ui: { ...d.ui, cursor: 9 } });
  add("now settings row", { ...d, ui: { ...d.ui, cursor: 99 } });
  add("table 4", { ...d, ui: { ...d.ui, screen: "table", table: "4" } });
  add("table 5 open", { ...d, ui: { ...d.ui, screen: "table", table: "5" } });
  add("table 3 dirty", { ...d, ui: { ...d.ui, screen: "table", table: "3" } });
  const clash = apply(d.floor, { type: "order", table: "4", seat: 2, dish: "chowder" }, T0).floor;
  add("alert", { floor: clash, ui: { ...d.ui, screen: "alert", alertId: clash.alerts[0]!.id } });
  add("voice", { ...d, ui: { ...d.ui, screen: "voice", voice: { phase: "listening", startedAt: T0 } } });
  add("thinking", { ...d, ui: { ...d.ui, screen: "voice", voice: { phase: "thinking", startedAt: T0 } } });
  add("confirm", heard(d, "table 4 seat 2 is allergic to shellfish", T0));
  add("confirm note", heard({ ...d, ui: { ...d.ui, cursor: 0 } }, "they would like the booth by the window next time please", T0));
  add("answer", heard(d, "does the clam chowder have shellfish", T0));
  add("settings", { ...d, ui: { ...d.ui, screen: "settings" } });
  const c = counter();
  add("counter", c);
  add("counter next", { ...c, ui: { ...c.ui, seatCursor: 8 } });
  add("counter settings", { ...c, ui: { ...c.ui, seatCursor: 9 } });
  add("counter alert", { ...c, ui: { ...c.ui, screen: "alert", alertId: c.floor.alerts.find((alert) => alert.priority === 4)!.id } });
  add("counter answer", heard(c, "does the uni have shellfish", T0));
  return out;
}

function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test("every screen fits the Even Hub page limits and passes the SDK's own validator", () => {
  for (const [name, hud] of everyScreen()) {
    assert.ok(hud.text.length <= MAX_TEXT, `${name}: ${hud.text.length} text containers`);
    assert.ok(hud.images.length <= MAX_IMAGES, `${name}: ${hud.images.length} images`);
    assert.equal(hud.text.filter((box) => box.capture).length, 1, `${name}: one capture container`);
    const ids = [...hud.text.map((box) => box.id), ...hud.images.map((box) => box.id)];
    assert.equal(new Set(ids).size, ids.length, `${name}: unique ids`);
    const names = [...hud.text.map((box) => box.name), ...hud.images.map((box) => box.name)];
    assert.equal(new Set(names).size, names.length, `${name}: unique names`);
    for (const box of [...hud.text, ...hud.images]) {
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= W && box.y + box.height <= H, `${name}: ${box.name} on screen`);
    }
    for (const box of hud.images) {
      assert.ok(box.width >= IMAGE_MIN && box.width <= IMAGE_MAX_W, `${name}: ${box.name} width ${box.width}`);
      assert.ok(box.height >= IMAGE_MIN && box.height <= IMAGE_MAX_H, `${name}: ${box.name} height ${box.height}`);
      for (const other of hud.images) if (other !== box) assert.equal(overlaps(box, other), false, `${name}: ${box.name} overlaps ${other.name}`);
      for (const text of hud.text) {
        if (text.capture || !text.content.trim()) continue;
        assert.equal(overlaps(box, text), false, `${name}: image ${box.name} covers text ${text.name}`);
      }
    }
    for (const box of hud.text) assert.ok(box.brightness >= 1 && box.brightness <= 4, `${name}: ${box.name} brightness`);
    const layout = createLayout(hud);
    const check = validateEvenHubPageContainer(layout);
    assert.equal(check.valid, true, `${name}: ${check.valid ? "" : check.message}`);
  }
});

test("words-only screens keep every word: no meaning lives only in an icon", () => {
  const d = diner();
  const words = hudFor({ ...d, ui: { ...d.ui, icons: false } }, T0);
  assert.equal(words.images.length, 0);
  const rows = words.text.filter((box) => box.name.startsWith("row")).map((box) => box.content);
  assert.ok(rows.every((row) => /^(> )?T\d/.test(row) || row.length > 0));
  assert.match(rows[0]!, /^> T\d/, "the cursor is a word when there are no images");
  assert.equal(wordsOnly(hudFor(d, T0)).images.length, 0);
});

test("the home screen is icon-first: status chips, floor map, row gutter, gesture strip", () => {
  const hud = hudFor(diner(), T0);
  assert.deepEqual(hud.images.map((box) => box.name), ["ico-status", "ico-map", "ico-rows", "ico-strip"]);
  const map = hud.images.find((box) => box.name === "ico-map")!;
  const labels = map.cells.filter((cell) => cell.kind === "label").map((cell) => (cell as { text: string }).text);
  assert.deepEqual(labels, ["1", "2", "3", "4", "5", "6", "7", "8"]);
  // Table 2 and 4 both have a severe allergy: a filled (inverted) allergen tile on their map tile.
  assert.ok(map.cells.filter((cell) => cell.kind === "icon" && cell.invert).length >= 2);
});

test("a severe allergy takes the whole screen once, with the allergen as a big filled tile", () => {
  let state = diner();
  state = { ...state, floor: apply(state.floor, { type: "order", table: "4", seat: 2, dish: "chowder" }, T0).floor };
  const { floorChanged } = awaitModel();
  state = floorChanged(state, state.floor);
  assert.equal(state.ui.screen, "alert");
  const hud = hudFor(state, T0);
  const big = hud.images.find((box) => box.name === "ico-big")!;
  assert.ok(big.cells.some((cell) => cell.kind === "icon" && cell.icon === "shellfish" && cell.invert));
  assert.match(hud.text.find((box) => box.name === "header")!.content, /ALLERGY · Table 4 · seat 2/);
  // Tap swaps the dish; the interrupt does not come back.
  const step = handle(state, { kind: "tap" }, T0 + 1000);
  assert.equal(step.commands[0]?.kind, "act");
  assert.equal(step.state.ui.screen, "now");
  assert.equal(step.state.floor.alerts.some((alert) => alert.kind === "allergy"), false);
});

test("changing only words keeps the page shape, so the glasses update text in place", () => {
  const d = diner();
  const a = hudFor(d, T0);
  const b = hudFor({ ...d, ui: { ...d.ui, cursor: 1 } }, T0);
  assert.equal(shapeOf(a), shapeOf(b));
});

function awaitModel() {
  // Imported lazily to keep the test list readable.
  return { floorChanged: modelFloorChanged };
}
import { floorChanged as modelFloorChanged } from "../src/model";
