import { strict as assert } from "node:assert";
import { test } from "node:test";
import { validateEvenHubPageContainer } from "@evenrealities/even_hub_sdk";
import { coachSections } from "../../../shared/coach";
import { apply, refresh } from "../../../shared/engine";
import { counterFloor, dinerFloor, waiterFloor } from "../../../shared/sample";
import { createLayout, shapeOf, wordsOnly } from "../src/even";
import { H, IMAGE_MAX_H, IMAGE_MAX_W, IMAGE_MIN, MAX_IMAGES, MAX_TEXT, W, hudFor, type Hud } from "../src/hud";
import { ambient, entries, floorChanged, handle, initialUi, type Screen, type State } from "../src/model";
import { textWidth } from "../src/textfit";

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
  const c = counter();
  const w: State = { floor: refresh(waiterFloor(T0), T0), ui: initialUi("floor", "sample", true, false, true) };
  const noted = apply(w.floor, { type: "note", table: "4", seat: 2, text: "Prefers dressing on the side" }, T0).floor;
  for (const [name, screen, table, seat] of [
    ["waiter guest", "guest", "4", 2], ["waiter facts", "guest-facts", "4", 2],
    ["walk-in unknown", "guest", "3", 1], ["regular", "guest", "2", 1],
    ["waiter table", "table", "4", 1],
  ] as const) add(name, { floor: noted, ui: { ...w.ui, screen, table, seat } });
  for (const [section, group] of coachSections("floor").entries()) {
    for (let index = 0; index < group.cards.length; index++) add(`waiter coach ${section}/${index}`, { ...w, ui: { ...w.ui, screen: "coach-card", section, index } });
  }
  add("waiter note preview", ambient(w, "note table 4 seat 2 prefers dressing on the side", T0).state);
  add("waiter draft", { floor: apply(w.floor, { type: "order", table: "4", seat: 1, dish: "salmon" }, T0).floor, ui: { ...w.ui, screen: "table", table: "4" } });
  const surface = (state: State, screen: Screen, ui: Partial<State["ui"]> = {}) =>
    add(screen, { ...state, ui: { ...state.ui, ...ui, screen } });
  add("now", d);
  add("cloud without Telegram", { ...d, ui: { ...d.ui, link: "cloud" } });
  add("counter without Telegram", { ...c, ui: { ...c.ui, link: "cloud" } });
  add("now scrolled", { ...d, ui: { ...d.ui, cursor: 9 } });
  surface(d, "table", { table: "4" });
  surface(d, "table", { table: "5" });
  surface(d, "table", { table: "3" });
  add("diner allergy", floorChanged(d, apply(d.floor, { type: "order", table: "4", seat: 2, dish: "chowder" }, T0).floor));
  add("counter allergy", floorChanged(c, c.floor));
  surface(d, "voice", { voice: { phase: "listening", startedAt: T0 } });
  surface(c, "voice", { voice: { phase: "thinking", startedAt: T0, channel: "manager" } });
  add("confirm message", ambient(c, "tell the back two more uni for seat five", T0).state);
  add("long confirm", ambient(c, `tell the back ${"W".repeat(160)}`, T0).state);
  add("confirm note", ambient(d, "note seat 2 at table 4 prefers a booth", T0).state);
  surface(c, "counter", { cursor: 4 });
  surface(c, "counter", { cursor: 1 });
  surface(c, "course", { index: 3 });
  surface(c, "course-actions", { index: 3 });
  surface(c, "guest", { table: "counter", seat: 3 });
  surface(c, "guest-actions", { table: "counter", seat: 3 });
  surface(c, "tags", { table: "counter", seat: 3 });
  surface(c, "allergens", { table: "counter", seat: 3 });
  surface(c, "severity", { table: "counter", seat: 3, subject: "peanut" });
  surface(d, "menu");
  surface(d, "dish", { subject: "chowder" });
  surface(d, "dish-actions", { subject: "chowder", table: "4" });
  surface(d, "order-seats", { subject: "chowder", table: "4" });
  surface(d, "guests", { table: "4" });
  surface(d, "party-size", { table: "5" });
  surface(d, "requests", { table: "4" });
  surface(c, "channels");
  surface(c, "settings");
  surface(c, "coach");
  for (let section = 0; section < 5; section++) surface(c, "coach-card", { section, index: 0 });
  surface(d, "messages");
  const f = apply(apply(d.floor, { type: "inbox", channel: "kitchen", text: "Can you bring fries to the pass?", from: "Luis" }, T0).floor,
    { type: "note", table: "4", seat: 3, text: "A".repeat(160) }, T0).floor;
  surface({ ...d, floor: f }, "messages", { cursor: 1 });
  surface({ ...d, floor: f }, "replies", { subject: f.messages[0]!.id });
  surface({ ...d, floor: f }, "message-body", { subject: f.messages[0]!.id });
  surface({ ...d, floor: f }, "notes", { cursor: 1 });
  surface({ ...d, floor: f }, "note", { subject: f.notes[0]!.id });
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
    for (const box of hud.text) {
      assert.ok(box.brightness >= 1 && box.brightness <= 4, `${name}: ${box.name} brightness`);
      if (box.capture) continue;
      for (const line of box.content.split("\n")) {
        assert.ok(textWidth(line) <= box.width - 4 - 2 * (box.padding ?? 0), `${name}: ${box.name} fits`);
        assert.doesNotMatch(line, /[^ -~·]/);
      }
      for (const other of hud.text) if (other !== box && !other.capture) {
        assert.equal(overlaps(box, other), false, `${name}: ${box.name} overlaps ${other.name}`);
      }
    }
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
  // Tap acknowledges the warning only; it does not change food or clear dietary restrictions.
  const step = handle(state, { kind: "tap" }, T0 + 1000);
  assert.equal(step.commands[0]?.kind, "act");
  assert.equal(step.state.ui.screen, "now");
  assert.equal(step.state.floor.alerts.some((alert) => alert.kind === "allergy"), false);
  assert.equal(step.commands[0]?.kind === "act" && step.commands[0].action.type, "ack");
  assert.equal(step.state.floor.tables.find(t => t.id === "4")?.orders.at(-1)?.dish, "chowder");
});

test("changing only words keeps the page shape, so the glasses update text in place", () => {
  const d = diner();
  const a = hudFor(d, T0);
  const b = hudFor({ ...d, ui: { ...d.ui, cursor: 1 } }, T0);
  assert.equal(shapeOf(a), shapeOf(b));
  const inbox = { ...d, ui: { ...d.ui, screen: "messages" as const } };
  assert.equal(entries(inbox)[0]?.label, "New message");
});

function awaitModel() {
  // Imported lazily to keep the test list readable.
  return { floorChanged };
}
