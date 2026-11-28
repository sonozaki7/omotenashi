import { strict as assert } from "node:assert";
import { test } from "node:test";
import { apply, refresh } from "../../../shared/engine";
import { routeUtterance } from "../../../shared/intents";
import { counterFloor, dinerFloor } from "../../../shared/sample";
import { ambient, CONFIRM_MS, floorChanged, handle, initialUi, tickUi, UNDO_MS, type State } from "../src/model";

const T = 100_000;
const counter = () => refresh(counterFloor(T), T);
const diner = () => refresh(dinerFloor(T), T);

test("only deliberate notes and messages (plus controls) pass the room mic", () => {
  const floor = counter();
  for (const phrase of ["nice weather", "seat 3 done", "86 uni", "table 6 wants the check", "does the uni have shellfish?",
    "Omo, plate next", "I'm allergic to sesame", "next we have Hokkaido scallop", "tell the ownerless no", "message a stranger",
    "note seat 0 no wasabi", "note seat 300 no wasabi", "remember", "This is noteworthy", "the manager is coming"]) {
    assert.deepEqual(routeUtterance(phrase, floor, { table: "counter", seat: 3 }), { kind: "ignore" }, phrase);
  }
  for (const word of ["yes", "ok", "send", "cancel", "no", "stop", "undo"]) {
    const expected = ["yes", "ok", "send"].includes(word) ? "yes" : word === "undo" ? "undo" : "no";
    assert.deepEqual(routeUtterance(`Omo, ${word}!`, floor), { kind: "control", control: expected });
  }
});

test("notes prioritize named targets, then the current seat/table, then shift", () => {
  const c = counter(), f = diner();
  const place = { table: "counter", seat: 4 };
  const expected = { kind: "note", action: { type: "note", table: "counter", seat: 3, text: "Prefers less rice" } };
  for (const phrase of ["note seat three prefers less rice", "note for seat 3 prefers less rice", "seat three note prefers less rice"]) {
    assert.deepEqual(routeUtterance(phrase, c, place), expected);
  }
  assert.deepEqual(routeUtterance("remember light wasabi", c, place), {
    kind: "note", action: { type: "note", ...place, text: "Light wasabi" },
  });
  assert.deepEqual(routeUtterance("table four note needs a high chair", f, { table: "1", seat: 1 }), {
    kind: "note", action: { type: "note", table: "4", text: "Needs a high chair" },
  });
  assert.deepEqual(routeUtterance("note for seat 2 at table 4 bring water", f), {
    kind: "note", action: { type: "note", table: "4", seat: 2, text: "Bring water" },
  });
  assert.deepEqual(routeUtterance("shift note count the trays", c, place), {
    kind: "note", action: { type: "note", text: "Count the trays" },
  });
  assert.deepEqual(routeUtterance("note buy lemons", f), { kind: "note", action: { type: "note", text: "Buy lemons" } });
  f.tables[3]!.label = "B2";
  assert.deepEqual(routeUtterance("note for table B2, seat two likes the booth", f), {
    kind: "note", action: { type: "note", table: "4", seat: 2, text: "Likes the booth" },
  });
  assert.deepEqual(routeUtterance("note table 99 buy lemons", f, { table: "1" }), { kind: "ignore" });
});

test("messages accept aliases and punctuation, preserve message words and detect explicit seat references", () => {
  const floor = counter();
  for (const phrase of ["Omo, tell the back two more uni for seat five", "ask Back kitchen to two more uni for seat 5",
    "back: two more uni for seat 5", "to back, two more uni for seat five", "ping the kitchen that two more uni for seat 5"]) {
    assert.deepEqual(routeUtterance(phrase, floor, { table: "counter", seat: 7 }), {
      kind: "message", action: { type: "message", channel: "kitchen", text: "2 more uni for seat 5", table: "counter", seat: 5 },
    }, phrase);
  }
  assert.deepEqual(routeUtterance("message the manager walk-in for two at 8:30?", floor), {
    kind: "message", action: { type: "message", channel: "manager", text: "Walk-in for 2 at 8:30?" },
  });
  assert.deepEqual(routeUtterance("tell host seats are ready", diner()), {
    kind: "message", action: { type: "message", channel: "host", text: "Seats are ready" },
  });
  assert.deepEqual(routeUtterance("Tell the back hello", floor, { channel: "manager" }), {
    kind: "message", action: { type: "message", channel: "manager", text: "Tell the back hello" },
  });
});

const state = (link: "sample" | "cloud" | "live" = "sample"): State => ({ floor: diner(), ui: initialUi("floor", link) });

test("press, speak, release: confirm after 3 seconds without retaining ignored speech", () => {
  const s = state();
  assert.equal(ambient(s, "table 6 wants the check", T).state, s);
  const start = handle(s, { kind: "hold", phase: "start" }, T);
  assert.deepEqual(start.commands, [{ kind: "mic", on: true }]);
  const stop = handle(start.state, { kind: "hold", phase: "release" }, T + 50);
  assert.deepEqual(stop.commands, [{ kind: "mic", on: false }]);
  assert.equal(ambient(stop.state, "private words unrelated to service", T).state.ui.screen, "now");
  const pending = ambient(stop.state, "note table 4 party likes the booth", T + 100).state;
  assert.equal(pending.ui.screen, "confirm");
  assert.equal(tickUi(pending, T + 100 + CONFIRM_MS - 1).commands.length, 0);
  const saved = tickUi(pending, T + 100 + CONFIRM_MS);
  assert.equal(saved.state.floor.notes[0]!.table, "4");
  assert.equal(saved.state.floor.tables.find((item) => item.id === "4")?.seats[0]?.notes.length, 0, "a table note is not a seat 1 note");
});

test("cancel stops a pending note; undo removes just that note, preserving updates from other people", () => {
  const preview = ambient(state(), "note table 4 seat 2 likes the booth", T).state;
  for (const cancelled of [ambient(preview, "cancel", T + 1), handle(preview, { kind: "double" }, T + 1)]) {
    assert.equal(cancelled.state.floor.notes.length, 0);
    assert.equal(tickUi(cancelled.state, T + CONFIRM_MS).commands.length, 0);
  }
  const saved = ambient(preview, "yes", T + 1);
  assert.equal(saved.state.floor.notes.length, 1);
  const withInbox = floorChanged(saved.state, apply(saved.state.floor, { type: "inbox", channel: "kitchen", text: "Plate ready" }, T + 2).floor);
  const reverted = ambient(withInbox, "undo", T + 3);
  assert.equal(reverted.state.floor.notes.length, 0);
  assert.equal(reverted.state.floor.messages.length, 1);
  assert.equal(reverted.state.floor.tables.find((item) => item.id === "4")?.seats[1]?.notes.length, 0);
  assert.equal(reverted.commands[0]?.kind, "practice-undo");
  assert.equal(ambient(withInbox, "undo", T + 1 + UNDO_MS).commands.length, 0);
  assert.equal(ambient(state(), "yes", T).state.ui.screen, "now");
});

for (const link of ["live", "cloud"] as const) test(`${link} voice sends no irreversible action until the undo window expires`, () => {
  const preview = ambient(state(link), "Tell the kitchen salmon in 4 min", T).state;
  const confirmed = ambient(preview, "send", T + 20);
  assert.equal(confirmed.state.ui.queue.length, 1);
  assert.deepEqual(confirmed.commands, []);
  assert.deepEqual(tickUi(confirmed.state, T + 20 + UNDO_MS - 1).commands, []);
  const retracted = ambient(confirmed.state, "undo", T + 21);
  assert.deepEqual(tickUi(retracted.state, T + 20 + UNDO_MS).commands, []);
  const delivered = tickUi(confirmed.state, T + 20 + UNDO_MS);
  assert.equal(delivered.commands.length, 1);
  assert.equal(delivered.state.floor.messages[0]?.text, "Salmon in 4 min");
  assert.deepEqual(tickUi(delivered.state, T + 20 + UNDO_MS + 1).commands, []);
});
