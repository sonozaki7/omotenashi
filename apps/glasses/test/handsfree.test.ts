import { strict as assert } from "node:assert";
import { test } from "node:test";
import { refresh } from "../../../shared/engine";
import { routeUtterance } from "../../../shared/intents";
import { counterFloor, dinerFloor } from "../../../shared/sample";
import { SUGGEST_MS, ambient, initialUi, tickUi, type State } from "../src/model";

const T0 = Date.UTC(2026, 10, 28, 23, 42);
const diner = (): State => ({ floor: refresh(dinerFloor(T0), T0), ui: initialUi("floor", "sample") });
const counter = (): State => {
  const floor = refresh(counterFloor(T0), T0);
  // Treat the opening interrupt as seen so the tests start on the counter screen.
  return { floor, ui: { ...initialUi("counter", "sample"), shown: floor.alerts.filter((alert) => alert.priority === 4).map((alert) => alert.id) } };
};

test("guests' small talk is dropped: nothing changes and nothing is kept", () => {
  const state = counter();
  for (const phrase of [
    "this is the best fish I have had all year",
    "did you see the game last night",
    "can you pass the soy sauce",
    "we should come back in spring",
  ]) {
    assert.equal(routeUtterance(phrase, state.floor).kind, "ignore", phrase);
    const step = ambient(state, phrase, T0);
    assert.equal(step.state, state, `${phrase}: state untouched`);
    assert.deepEqual(step.commands, []);
  }
});

test("staff phrases act without a wake word; free-form notes need one", () => {
  const floor = diner().floor;
  assert.equal(routeUtterance("table 4 wants the check", floor).kind, "command");
  assert.equal(routeUtterance("86 the pecan pie", floor).kind, "command");
  assert.equal(routeUtterance("the couple by the window seem tense", floor, { table: "7" }).kind, "ignore");
  const noted = routeUtterance("Omo, the couple by the window seem tense", floor, { table: "7" });
  assert.equal(noted.kind, "command");
  assert.equal(noted.kind === "command" && noted.intent.action.type, "note");
});

test("chef, hands full: 'seat 3 done', 'seat 6 done', then naming the next dish plates it", () => {
  let state = counter();
  state = ambient(state, "seat three done", T0).state;
  assert.equal(state.ui.screen, "confirm");
  state = tickUi(state, T0 + 3_000).state; // countdown runs out: saved
  state = ambient(state, "seat six is done", T0 + 4_000).state;
  state = tickUi(state, T0 + 7_000).state;
  assert.equal(state.floor.tables[0]?.seats.every((seat) => seat.done), true);
  // The chef tells the guests what is coming. That call-out is the "next course" command.
  state = ambient(state, "next we have Hokkaido scallop with sudachi", T0 + 8_000).state;
  assert.equal(state.ui.pending?.reason, "You called it");
  state = tickUi(state, T0 + 11_000).state;
  assert.equal(state.floor.course, 3);
});

test("a guest mentioning an allergy becomes a suggestion that needs a spoken yes", () => {
  let state = counter();
  state = { ...state, ui: { ...state.ui, seatCursor: 6 } }; // the chef is looking at seat 7
  state = ambient(state, "oh I'm allergic to sesame actually", T0).state;
  assert.equal(state.ui.screen, "confirm");
  assert.equal(state.ui.pending?.auto, false);
  assert.equal(state.ui.pending?.reason, "A guest said");
  assert.deepEqual(state.ui.pending?.intent.action, { type: "restrict", table: "counter", seat: 7, allergen: "sesame", severity: "severe" });
  // Without a yes it expires unsaved.
  const expired = tickUi(state, T0 + SUGGEST_MS).state;
  assert.equal(expired.floor.tables[0]?.seats[6]?.restrictions.length, 0);
  // With a yes it is saved.
  const saved = ambient(state, "yes", T0 + 2_000).state;
  assert.deepEqual(saved.floor.tables[0]?.seats[6]?.restrictions, [{ allergen: "sesame", severity: "severe" }]);
});

test("spoken controls: 'yes' is a tap, 'cancel' cancels, 'undo' undoes, 'back' never exits", () => {
  let state = diner();
  // Cursor is on the top alert; "yes" does it.
  const top = state.floor.alerts[0]!;
  const yes = ambient(state, "yes", T0);
  assert.equal(yes.commands[0]?.kind, "act");
  assert.equal(yes.state.floor.alerts.some((alert) => alert.id === top.id), false);
  const undone = ambient(yes.state, "undo", T0 + 1_000).state;
  assert.equal(undone.floor.alerts.some((alert) => alert.id === top.id), true);

  state = ambient(diner(), "table 7 needs a refill", T0).state;
  assert.equal(state.ui.screen, "confirm");
  state = ambient(state, "cancel", T0 + 500).state;
  assert.equal(state.ui.screen, "now");
  assert.equal(state.floor.tables.find((table) => table.id === "7")?.requests.length, 0);

  assert.deepEqual(ambient(diner(), "back", T0).commands, [], "no exit by voice");
});

test("a guest's menu question is answered on the glasses", () => {
  const state = ambient(diner(), "excuse me does the clam chowder have dairy", T0).state;
  assert.equal(state.ui.screen, "answer");
  assert.equal(state.ui.answer?.verdict, "yes");
});
