import { strict as assert } from "node:assert";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { refresh } from "../../../shared/engine.js";
import { dinerFloor } from "../../../shared/sample.js";
import { createApp } from "../src/app.js";
import { eventToReservation } from "../src/connectors/calendar.js";
import { ClaudeIntents } from "../src/connectors/claude.js";
import { pageToDish } from "../src/connectors/notion.js";
import { Telegram, callbackAction, formatEffect, kitchenAction } from "../src/connectors/telegram.js";
import { Rooms } from "../src/rooms.js";

const T0 = Date.UTC(2026, 10, 28, 23, 42);
const floor = () => refresh(dinerFloor(T0), T0);

test("telegram: effects become short kitchen messages with buttons", () => {
  const ticket = formatEffect({ kind: "ticket", table: "4", text: "T4: S2 Clam chowder" }, "ROSIES");
  assert.equal(ticket.text, "🧾 T4: S2 Clam chowder");
  assert.deepEqual(ticket.buttons, [{ text: "✅ Up T4", data: "up:ROSIES:4" }]);
  const allergy = formatEffect({ kind: "swap", table: "4", severe: true, text: "T4 S2: Clam chowder > Tomato soup" }, "ROSIES");
  assert.match(allergy.text, /<b>T4 S2: Clam chowder &gt; Tomato soup<\/b>/);
});

test("telegram: kitchen replies become floor actions", () => {
  assert.deepEqual(kitchenAction("up 4", floor()), { type: "up", table: "4" });
  assert.deepEqual(kitchenAction("4 is up", floor()), { type: "up", table: "4" });
  assert.deepEqual(kitchenAction("/86 pecan pie", floor()), { type: "out", dish: "pie" });
  assert.deepEqual(kitchenAction("salmon 4 min", floor()), { type: "kitchen", text: "salmon 4 min" });
  assert.deepEqual(callbackAction("up:ROSIES:2"), { room: "ROSIES", action: { type: "up", table: "2" }, answer: "T2 is up" });
});

test("telegram: sends through the Bot API when configured, logs when not", async () => {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }) as typeof fetch;
  await new Telegram("TOKEN", "-100", fake).send([{ kind: "fire", table: "2", text: "Fire T2: Wings" }], "ROSIES");
  assert.equal(calls[0]?.url, "https://api.telegram.org/botTOKEN/sendMessage");
  assert.equal(calls[0]?.body.chat_id, "-100");
  const lines: string[] = [];
  await new Telegram(undefined, undefined, fake, (line) => lines.push(line)).send([{ kind: "out", text: "86 Pecan pie" }], "X");
  assert.equal(calls.length, 1, "dry run sends nothing");
  assert.match(lines[0]!, /dry-run.*86 Pecan pie/);
});

test("notion: a menu row becomes a dish with allergens and swaps", () => {
  const row = pageToDish({
    id: "abcdef1234567890",
    properties: {
      Name: { type: "title", title: [{ plain_text: "New England clam chowder" }] },
      Short: { type: "rich_text", rich_text: [{ plain_text: "Clam chowder" }] },
      Allergens: { type: "multi_select", multi_select: [{ name: "Shellfish" }, { name: "Dairy" }, { name: "Tree nut" }] },
      Section: { type: "select", select: { name: "Starters" } },
      Swaps: { type: "rich_text", rich_text: [{ plain_text: "shellfish: tomato-soup" }] },
      "86": { type: "checkbox", checkbox: true },
    },
  });
  assert.ok(row);
  assert.equal(row.dish.id, "clam-chowder");
  assert.deepEqual(row.dish.allergens, ["shellfish", "dairy", "treenut"]);
  assert.equal(row.dish.section, "starters");
  assert.deepEqual(row.dish.subs, { shellfish: "tomato-soup" });
  assert.equal(row.dish.out, true);
});

test("calendar: a booking event becomes a reservation with allergies, tags and table", () => {
  const booking = eventToReservation({
    id: "e1",
    summary: "Park x5",
    start: { dateTime: "2026-11-28T19:30:00-05:00" },
    description: "table: 5\nallergy: tree nut (severe), seat 1\nanniversary\nwindow if possible",
  });
  assert.ok(booking);
  assert.equal(booking.name, "Park");
  assert.equal(booking.guests, 5);
  assert.equal(booking.table, "5");
  assert.deepEqual(booking.restrictions, [{ allergen: "treenut", severity: "severe", seat: 1 }]);
  assert.deepEqual(booking.tags, ["anniversary"]);
  assert.deepEqual(booking.notes, ["window if possible"]);
  assert.equal(eventToReservation({ id: "x", summary: "Gone", status: "cancelled", start: { dateTime: "2026-11-28T19:00:00Z" } }), null);
});

function fakeClaude(text: string): Anthropic {
  return { beta: { messages: { create: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text }] }) } } } as unknown as Anthropic;
}

test("claude: a placed action must name real things, or it is dropped", async () => {
  const good = new ClaudeIntents(undefined, fakeClaude(JSON.stringify({ action: { type: "request", table: "4", kind: "check" }, confirm: "T4 check" })));
  assert.deepEqual(await good.place("the booth wants to pay", floor(), "4"), { action: { type: "request", table: "4", kind: "check" }, confirm: "T4 check" });
  const invented = new ClaudeIntents(undefined, fakeClaude(JSON.stringify({ action: { type: "order", table: "4", dish: "lobster-roll" }, confirm: "x" })));
  assert.equal(await invented.place("lobster roll for four", floor(), "4"), null);
  const none = new ClaudeIntents(undefined, fakeClaude(JSON.stringify({ action: { type: "none" }, confirm: "" })));
  assert.equal(await none.place("nice weather", floor()), null);
  assert.equal(new ClaudeIntents(undefined).enabled, false);
});

test("http: a device gets its own floor; actions apply; team rooms are shared; voice discards audio", async () => {
  const rooms = new Rooms();
  const sent: string[] = [];
  const telegram = new Telegram(undefined, undefined, fetch, (line) => sent.push(line));
  const server = createApp({
    rooms,
    telegram,
    claude: new ClaudeIntents(undefined),
    whisper: { transcribe: async () => "table four wants the check" },
    kitchenRoom: "ROSIES",
    version: "test",
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const device = { "x-omotenashi-device": "device-aaaaaa" };
    assert.equal((await fetch(`${base}/api/floor`)).status, 400, "device header required");
    const first = await (await fetch(`${base}/api/floor`, { headers: device })).json() as { floor: { venue: { name: string } } };
    assert.equal(first.floor.venue.name, "Rosie's Diner");

    const acted = await (await fetch(`${base}/api/action`, {
      method: "POST",
      headers: { ...device, "content-type": "application/json" },
      body: JSON.stringify({ action: { type: "check", table: "6" } }),
    })).json() as { floor: { tables: { id: string; state: string }[] }; said: string };
    assert.equal(acted.said, "T6: check dropped");

    // Two servers in the team room see each other's changes; the kitchen hears them.
    const team = (id: string) => ({ "x-omotenashi-device": id, "x-omotenashi-room": "rosies", "content-type": "application/json" });
    await fetch(`${base}/api/action`, { method: "POST", headers: team("server-one-1"), body: JSON.stringify({ action: { type: "fire", table: "4" } }) });
    const other = await (await fetch(`${base}/api/floor`, { headers: team("server-two-2") })).json() as { floor: { tables: { id: string; orders: { status: string }[] }[] } };
    assert.ok(other.floor.tables.find((table) => table.id === "4")?.orders.some((line) => line.status === "firing"));
    assert.ok(sent.some((line) => line.includes("Fire T4")), "the team room's fire reached the kitchen channel");

    const voice = await (await fetch(`${base}/api/voice?purpose=ptt`, { method: "POST", headers: device, body: new Uint8Array(6400) })).json() as { text: string; intent: { action: unknown } };
    assert.equal(voice.text, "table four wants the check");
    assert.deepEqual(voice.intent.action, { type: "request", table: "4", kind: "check" });

    // A kitchen reply in the Telegram group lands on the team floor.
    await fetch(`${base}/api/telegram`, { method: "POST", body: JSON.stringify({ message: { text: "up 4" } }) });
    const after = await (await fetch(`${base}/api/floor`, { headers: team("server-two-2") })).json() as { floor: { alerts: { kind: string; table?: string }[] } };
    assert.ok(after.floor.alerts.some((alert) => alert.kind === "food-up" && alert.table === "4"));

    const big = await fetch(`${base}/api/action`, { method: "POST", headers: { ...device, "content-type": "application/json" }, body: "x".repeat(70_000) });
    assert.equal(big.status, 413);
  } finally {
    server.close();
  }
});
