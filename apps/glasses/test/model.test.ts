import { strict as assert } from "node:assert";
import { test } from "node:test";
import { refresh } from "../../../shared/engine";
import { counterFloor, dinerFloor } from "../../../shared/sample";
import { CONFIRM_MS, COUNTER_NEXT, handle, heard, homeRows, initialUi, tickUi, type State } from "../src/model";

const T0 = Date.UTC(2026, 10, 28, 23, 42);

function diner(): State {
  return { floor: refresh(dinerFloor(T0), T0), ui: initialUi("floor", "sample") };
}

/** Run inputs, counting gestures, and return the final state. */
function run(state: State, inputs: Parameters<typeof handle>[1][], now = T0): State {
  let current = state;
  for (const input of inputs) current = handle(current, input, now).state;
  return current;
}

test("the top of the queue is one tap away: the check request at table 6 takes 1 tap", () => {
  const state = diner();
  const index = homeRows(state.floor).findIndex((row) => row.kind === "alert" && row.alert.table === "6");
  const downs = Array.from({ length: index }, () => ({ kind: "down" as const }));
  const done = run(state, [...downs, { kind: "tap" }]);
  assert.equal(done.floor.tables.find((table) => table.id === "6")?.state, "check");
  assert.match(done.ui.flash?.text ?? "", /check dropped/);
  assert.ok(index <= 2, "a check request is near the top");
});

test("a voice note is hold, speak, release: confirmed after 3 seconds with no extra tap", () => {
  let state = diner();
  let step = handle(state, { kind: "hold", phase: "start" }, T0);
  assert.equal(step.state.ui.screen, "voice");
  assert.deepEqual(step.commands, [{ kind: "mic", on: true }]);
  step = handle(step.state, { kind: "hold", phase: "release" }, T0 + 2000);
  assert.deepEqual(step.commands, [{ kind: "mic", on: false }]);
  state = heard(step.state, "table four seat two is allergic to shellfish", T0 + 2600);
  assert.equal(state.ui.screen, "confirm");
  assert.equal(tickUi(state, T0 + 2600 + CONFIRM_MS - 1).state.ui.screen, "confirm");
  const saved = tickUi(state, T0 + 2600 + CONFIRM_MS);
  assert.equal(saved.state.ui.screen, "now");
  assert.equal(saved.commands[0]?.kind, "act");
  const seat = saved.state.floor.tables.find((table) => table.id === "4")?.seats[1];
  assert.deepEqual(seat?.restrictions, [{ allergen: "shellfish", severity: "severe" }]);
});

test("double-tap during the countdown cancels; double-tap after a change undoes it", () => {
  const state = heard(diner(), "table 7 needs a refill", T0);
  const cancelled = handle(state, { kind: "double" }, T0 + 500).state;
  assert.equal(cancelled.ui.screen, "now");
  assert.equal(cancelled.floor.tables.find((table) => table.id === "7")?.requests.length, 0);

  const applied = handle(state, { kind: "tap" }, T0 + 500).state;
  assert.equal(applied.floor.tables.find((table) => table.id === "7")?.requests.length, 1);
  const undone = handle(applied, { kind: "double" }, T0 + 1500);
  assert.equal(undone.state.floor.tables.find((table) => table.id === "7")?.requests.length, 0);
  assert.match(undone.state.ui.flash?.text ?? "", /Undone/);
});

test("double-tap on the home screen with nothing to undo asks the host to exit", () => {
  assert.deepEqual(handle(diner(), { kind: "double" }, T0).commands, [{ kind: "exit" }]);
});

test("a menu question opens the answer card, not an action", () => {
  const state = heard(diner(), "does the pecan pie have nuts", T0);
  assert.equal(state.ui.screen, "answer");
  assert.equal(state.ui.answer?.verdict, "yes");
});

test("counter: tapping the last seat still eating moves the cursor to 'next course'; one more tap plates it", () => {
  let state: State = { floor: refresh(counterFloor(T0), T0), ui: initialUi("counter", "sample") };
  // The scallop swap for seat 3 is a severe interrupt: it takes the screen first.
  state = handle({ ...state, ui: { ...state.ui, seatCursor: 2 } }, { kind: "surface", enter: true }, T0).state;
  assert.equal(state.ui.screen, "alert");
  state = handle(state, { kind: "tap" }, T0).state; // swap Hotate -> Kanpachi
  assert.equal(state.ui.screen, "counter");
  assert.equal(state.floor.tables[0]?.seats[2]?.swaps.c4, "kanpachi");
  state = handle(state, { kind: "tap" }, T0).state; // seat 3 clear
  assert.equal(state.ui.seatCursor, 5, "jumps to seat 6, the other one still eating");
  state = handle(state, { kind: "tap" }, T0).state; // seat 6 clear
  assert.equal(state.ui.seatCursor, COUNTER_NEXT);
  const plated = handle(state, { kind: "tap" }, T0);
  assert.equal(plated.state.floor.course, 3);
});
