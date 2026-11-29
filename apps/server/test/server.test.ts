import { strict as assert } from "node:assert";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type Anthropic from "@anthropic-ai/sdk";
import type { Floor } from "../../../shared/contract.js";
import { handoverText } from "../../../shared/handover.js";
import { refresh } from "../../../shared/engine.js";
import { dinerFloor } from "../../../shared/sample.js";
import { createApp, type Deps } from "../src/app.js";
import { eventToReservation } from "../src/connectors/calendar.js";
import { CLAUDE_MODEL, ClaudeHandover } from "../src/connectors/claude.js";
import { pageToDish } from "../src/connectors/notion.js";
import { Telegram, formatEffect, kitchenAction, type Fetch } from "../src/connectors/telegram.js";
import { readEnv } from "../src/env.js";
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
  assert.equal(kitchenAction("salmon 4 min", floor()), null, "free text is not a command");
});

test("telegram: config accepts an explicit map and both legacy kitchen settings", () => {
  assert.deepEqual([...readEnv({
    TELEGRAM_CHANNELS: " manager = -10020, frontdesk=-10030 ",
    TELEGRAM_CHAT_ID: "-10010",
    TELEGRAM_POLL: "1",
  }).telegramChannels], [["manager", "-10020"], ["frontdesk", "-10030"], ["kitchen", "-10010"]]);
  assert.equal(readEnv({ TELEGRAM_KITCHEN_CHAT: "-1009" }).telegramChannels.get("kitchen"), "-1009");
  assert.equal(readEnv({ TELEGRAM_CHANNELS: "kitchen=-10010", TELEGRAM_CHAT_ID: "-1009" }).telegramChannels.get("kitchen"), "-10010");
  assert.equal(readEnv({ TELEGRAM_POLL: "1" }).telegramPoll, true);
  assert.throws(() => readEnv({ TELEGRAM_CHANNELS: "manager=-1001,kitchen=-1001" }), /different group id/);
  assert.throws(() => readEnv({ TELEGRAM_CHANNELS: "kitchen=5" }), /Invalid/);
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

const channels = new Map([["kitchen", "-10010"], ["manager", "-10020"], ["bar", "-10030"], ["notes", "-10040"]]);
const group = (id: number) => ({ id, type: "supergroup" });
const OK = (result: unknown = {}) => Response.json({ ok: true, result });

type BotCall = { method: string; body: Record<string, unknown>; signal: AbortSignal | null | undefined };

function bot(handler: (call: BotCall, index: number) => Response | Promise<Response> = () => OK(), token: string | undefined = "TOKEN") {
  const calls: BotCall[] = [];
  const logs: string[] = [];
  const fetcher: Fetch = async (url, init) => {
    assert.match(String(url), /^https:\/\/api.telegram.org\/botTOKEN\//);
    const call = { method: String(url).split("/").pop()!, body: JSON.parse(String(init?.body)), signal: init?.signal };
    calls.push(call);
    return handler(call, calls.length);
  };
  return { telegram: new Telegram(token || undefined, channels, fetcher, (line) => logs.push(line)), calls, logs };
}

function fakeClaude(create: (request: Record<string, unknown>) => string | Promise<string>): ClaudeHandover {
  const client = {
    beta: { messages: { create: async (req: Record<string, unknown>) => ({
      stop_reason: "end_turn", content: [{ type: "text", text: await create(req) }],
    }) } },
  } as unknown as Anthropic;
  return new ClaudeHandover(undefined, client);
}

async function http(t: TestContext, options: Partial<Deps> = {}) {
  const rooms = new Rooms(() => T0);
  const fake = bot(() => OK(), "");
  const server = createApp({
    rooms,
    telegram: fake.telegram,
    claude: new ClaudeHandover(undefined),
    whisper: { transcribe: async () => "What a beautiful evening." },
    teamRoom: "ROSIES",
    telegramSecret: "test-secret",
    version: "test",
    ...options,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  t.after(close);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const headers = (room: string, device: string) => ({ "x-omotenashi-device": device, "x-omotenashi-room": room });
  return {
    close, base, rooms, ...fake,
    action: (action: unknown, mode = "floor", room = "ROSIES", device = "device-one") => fetch(`${base}/api/action?mode=${mode}`, {
      method: "POST", headers: headers(room, device), body: JSON.stringify({ action }),
    }),
    floor: async (mode = "floor", room = "ROSIES", device = "device-two") => (await (await fetch(`${base}/api/floor?mode=${mode}`, {
      headers: headers(room, device),
    })).json() as { floor: Floor }).floor,
    webhook: (update: unknown, secret = "test-secret") => fetch(`${base}/api/telegram`, {
      method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(update),
    }),
    handover: (mode = "floor", room = "ROSIES") => fetch(`${base}/api/handover?mode=${mode}`, {
      method: "POST", headers: headers(room, "device-one"), body: "{}",
    }),
  };
}

async function eventually(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await delay(10);
  }
  assert.fail("Expected state change did not arrive");
}

test("http: room connection status distinguishes configured Telegram, dry-run and an unlinked room", async (t) => {
  const configured = await http(t, { telegram: bot().telegram });
  const dry = await http(t);
  const connection = async (base: string, room: string) => {
    const response = await fetch(`${base}/api/floor`, { headers: { "x-omotenashi-device": "device-status", "x-omotenashi-room": room } });
    assert.equal(response.status, 200);
    return ((await response.json()) as { connection: { telegram: string } }).connection.telegram;
  };
  assert.equal(await connection(configured.base, "ROSIES"), "configured");
  assert.equal(await connection(configured.base, "WRONG"), "unlinked");
  assert.equal(await connection(configured.base, ""), "unlinked");
  assert.equal(await connection(dry.base, "ROSIES"), "dry-run");
});

test("http: devices get private samples; team actions are shared; voice returns only the permitted transcript", async (t) => {
  let transcript = "What a beautiful evening.";
  const app = await http(t, { whisper: { transcribe: async () => transcript } });
  assert.equal((await fetch(`${app.base}/api/floor`)).status, 400);
  assert.equal((await app.floor("floor", "", "device-one")).venue.name, "Rosie's Diner");
  const acted = await app.action({ type: "check", table: "4" }, "floor", "", "device-one");
  assert.equal(((await acted.json()) as { said: string }).said, "T4: check dropped");
  assert.notEqual((await app.floor("floor", "", "device-two")).tables.find((table) => table.id === "4")?.state, "check");

  await app.action({ type: "fire", table: "4" });
  assert.ok((await app.floor()).tables.find((table) => table.id === "4")?.orders.some((line) => line.status === "firing"));
  assert.ok(app.logs.some((line) => line.includes("Fire T4")), "the fire reached the dry-run kitchen");
  assert.equal(app.calls.length, 0);

  for (const [purpose, text] of [["ptt", "What a beautiful evening."], ["room", ""]] as const) {
    const voice = await fetch(`${app.base}/api/voice?purpose=${purpose}`, {
      method: "POST", headers: { "x-omotenashi-device": "device-one" }, body: new Uint8Array(6400),
    });
    assert.deepEqual(await voice.json(), { text });
  }
  transcript = "Tell the manager walk-in for two.";
  const addressed = await fetch(`${app.base}/api/voice?purpose=room`, {
    method: "POST", headers: { "x-omotenashi-device": "device-one" }, body: new Uint8Array(6400),
  });
  assert.deepEqual(await addressed.json(), { text: transcript });
  assert.equal((await app.floor("floor", "", "device-one")).messages.length, 0, "voice alone never posts");
  const big = await fetch(`${app.base}/api/action`, {
    method: "POST", headers: { "x-omotenashi-device": "device-one" }, body: "x".repeat(70_000),
  });
  assert.equal(big.status, 413);
});

test("telegram: team effect goes to its own chat and moves from pending to sent to seen", async (t) => {
  let accept!: () => void;
  const pending = new Promise<void>((resolve) => { accept = resolve; });
  const provider = bot(async ({ method }) => {
    if (method === "sendMessage") await pending;
    return OK();
  });
  const app = await http(t, provider);
  const response = await app.action({ type: "message", channel: "manager", text: "Two more & <urgent>", table: "counter", seat: 5 }, "counter");
  assert.equal(response.status, 200);
  assert.equal((await app.floor("counter")).messages[0]?.status, "pending");

  const first = provider.calls[0]!;
  assert.equal(first.method, "sendMessage");
  assert.equal(first.body.chat_id, "-10020");
  assert.match(String(first.body.text), /Chef · Sushi Kaito · Counter · Seat 5.*\nTwo more &amp; &lt;urgent&gt;/);
  const keyboard = (first.body.reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] }).inline_keyboard[0]!;
  assert.deepEqual(keyboard.map((button) => button.text), ["Seen", "On it"]);
  assert.ok(keyboard.every((button) => Buffer.byteLength(button.callback_data) <= 64));
  accept();
  await eventually(() => app.rooms.floor("ROSIES", "counter", true).floor.messages[0]?.status === "sent");

  const click = (data: string, chat: number, id: number) => ({
    update_id: id,
    callback_query: { id: String(id), data, message: { chat: group(chat) }, from: { first_name: "Ken" } },
  });
  await app.webhook(click(keyboard[0]!.callback_data, -10010, 1)); // mapped, but not the manager's group
  assert.equal((await app.floor("counter")).messages[0]?.status, "sent");
  await app.webhook(click(keyboard[0]!.callback_data, -10020, 2));
  assert.equal((await app.floor("counter")).messages[0]?.status, "seen");
  const onIt = click(keyboard[1]!.callback_data, -10020, 3);
  await app.webhook(onIt);
  await app.webhook(onIt); // Telegram retried the same update.
  const { messages } = await app.floor("counter");
  assert.equal(messages.length, 2);
  assert.equal(messages[1]?.status, "seen");
  assert.deepEqual([messages[0]?.text, messages[0]?.from, messages[0]?.channel, messages[0]?.seat], ["On it", "Ken", "manager", 5]);
  assert.equal((await app.floor()).messages.length, 0, "counter button does not affect the diner");
});

test("telegram: API failure marks failed; neither private nor other shared rooms post", async (t) => {
  const provider = bot(() => Response.json({ ok: false }, { status: 403 }));
  const app = await http(t, provider);
  const message = { type: "message", channel: "bar", text: "One more soda", table: "4", seat: 2 };
  await app.action(message);
  await eventually(() => app.rooms.floor("ROSIES", "floor", true).floor.messages[0]?.status === "failed");
  assert.equal(provider.calls[0]?.body.chat_id, "-10030");
  assert.match(String(provider.calls[0]?.body.text), /Server · Rosie's Diner · B · Table 4 · Seat 2/);
  await app.action(message, "floor", "");
  await app.action(message, "floor", "OTHER");
  assert.equal(provider.calls.length, 1);
  assert.equal(provider.logs.filter((line) => line.includes("One more soda")).length, 2);
});

test("telegram: private notes are not posted; saved team notes only go to a configured notes group", async (t) => {
  const provider = bot();
  const app = await http(t, provider);
  await app.action({ type: "note", text: "Bring the new menu tomorrow" }, "floor", "");
  await app.action({ type: "note", text: "Bring the new menu tomorrow" });
  assert.deepEqual(provider.calls.map((call) => call.body.chat_id), ["-10040"]);
  const unconfigured = new Telegram("TOKEN", new Map([["kitchen", "-10010"]]), async () => {
    assert.fail("unconfigured notes must not hit the API");
  });
  assert.equal(await unconfigured.send({ kind: "note", text: "Private note" }, "ROSIES", true), false);
});

test("telegram: webhook checks the secret; mapped text lands in the inbox; kitchen actions still work", async (t) => {
  const provider = bot();
  const app = await http(t, provider);
  const update = (id: number, chat: number, text: string) => ({
    update_id: id, message: { chat: group(chat), text, from: { first_name: "Ken" } },
  });
  assert.equal((await app.webhook(update(1, -10020, "Wrong secret"), "wrong")).status, 401);
  await app.webhook(update(2, -10099, "Wrong group"));
  await app.webhook(update(3, -10020, "Message from Ken"));
  await app.webhook(update(3, -10020, "Message from Ken"));
  await app.webhook(update(4, -10030, "up 4"));
  assert.deepEqual((await app.floor()).messages.map(({ channel, text, from, dir }) => [channel, text, from, dir]), [
    ["bar", "up 4", "Ken", "in"], ["manager", "Message from Ken", "Ken", "in"],
  ]);
  assert.equal((await app.floor("counter")).messages.length, 1, "bar isn't a counter channel");
  assert.equal((await app.floor("floor", "")).messages.length, 0, "private practice was not affected");
  await app.webhook(update(5, -10010, "up 4"));
  assert.ok((await app.floor()).alerts.some((alert) => alert.kind === "food-up" && alert.table === "4"));
  await app.webhook(update(6, -10010, "/86 uni"));
  assert.equal((await app.floor("counter")).menu.find((dish) => dish.id === "uni")?.out, true);
  await app.webhook(update(7, -10010, "Salmon 4 min"));
  assert.equal((await app.floor()).messages[0]?.text, "Salmon 4 min");
  assert.equal(provider.calls.length, 0, "do not echo inbound kitchen actions");

  const unauthenticated = await http(t, { telegram: provider.telegram, telegramSecret: undefined });
  assert.equal((await unauthenticated.webhook(update(8, -10020, "No secret configured"))).status, 401);
});

test("telegram: poller consumes updates in the team room, advances offset, and stops on close", async (t) => {
  let release!: () => void;
  const stopped = new Promise<void>((resolve) => { release = resolve; });
  const provider = bot(({ method, signal }, index) => {
    assert.equal(method, "getUpdates");
    if (index === 1) return OK([{ update_id: 17, message: { chat: group(-10020), text: "By polling" } }]);
    return new Promise<Response>((_, reject) => {
      signal!.addEventListener("abort", () => { release(); reject(signal!.reason); }, { once: true });
    });
  });
  const app = await http(t, { telegram: provider.telegram, telegramPoll: true });
  await eventually(() => provider.calls.length === 2);
  assert.deepEqual(provider.calls.map((call) => [call.body.timeout, call.body.offset]), [[25, undefined], [25, 18]]);
  assert.equal((await app.floor()).messages[0]?.text, "By polling");
  assert.equal((await app.webhook({})).status, 409);
  await app.close();
  await stopped;
  assert.equal(provider.calls.length, 2);
});

test("telegram: polling errors back off and shutdown cancels the wait", async () => {
  const fake = bot(() => Response.json({ ok: false }, { status: 409 }));
  const controller = new AbortController();
  const polling = fake.telegram.poll(async () => assert.fail("no update"), controller.signal);
  await eventually(() => fake.logs.length > 0);
  assert.match(fake.logs[0]!, /retrying in 1s/);
  controller.abort();
  await polling;
  assert.equal(fake.calls.length, 1);
});

test("handover: rule-built summary is sent to the manager unchanged and added to the floor", async (t) => {
  const provider = bot();
  const app = await http(t, provider);
  await app.action({ type: "note", text: "Save tomorrow's special" }, "counter");
  const base = handoverText(await app.floor("counter"));
  const response = await app.handover("counter");
  assert.deepEqual(await response.json(), { text: base, channel: "manager", posted: true, via: "rules" });
  const send = provider.calls.find((call) => call.body.chat_id === "-10020");
  assert.match(String(send?.body.text), /Save tomorrow's special/);
  assert.equal((await app.floor("counter")).messages[0]?.text, base);
  assert.equal((await app.floor("counter")).messages[0]?.status, "sent");

  const repeated = await app.handover("counter");
  assert.deepEqual(await repeated.json(), { text: base, channel: "manager", posted: true, via: "rules" },
    "a new summary does not quote older copies of itself");

  const privateResponse = await app.handover("counter", "");
  assert.equal((await privateResponse.json() as { posted: boolean }).posted, false);
  assert.equal(provider.calls.filter((call) => call.body.chat_id === "-10020").length, 2);
});

test("handover: a split Telegram send only reports delivery if every part posts", async (t) => {
  const provider = bot((_, index) => index === 1 ? OK() : Response.json({ ok: false }, { status: 429 }));
  const app = await http(t, provider);
  for (let i = 0; i < 8; i++) {
    app.rooms.act("ROSIES", "counter", { type: "note", text: "🍵".repeat(280) }, true);
  }
  const base = handoverText(await app.floor("counter"));
  assert.ok(base.length > 4_096);
  assert.deepEqual(await (await app.handover("counter")).json(), { text: base, channel: "manager", posted: false, via: "rules" });
  assert.equal((await app.floor("counter")).messages[0]?.status, "failed");
  assert.equal((await app.floor("counter")).messages[0]?.text, base);
  assert.equal(provider.calls.length, 2);
  assert.equal(provider.calls[0]?.body.reply_markup, undefined);
  assert.ok(provider.calls[1]?.body.reply_markup);
});

test("handover: rearranging existing words into a new name is rejected", async () => {
  const claude = fakeClaude(() => JSON.stringify({ text: "Kaito Sushi" }));
  assert.equal(await claude.rewrite("Handover: Sushi Kaito, Counter"), null);
});

test("handover: Claude can tighten a summary, but new numbers, names, and errors fall back", async (t) => {
  const provider = bot();
  let rewrite = "";
  const app = await http(t, {
    telegram: provider.telegram,
    claude: fakeClaude((req) => {
      assert.equal(req.model, CLAUDE_MODEL);
      assert.equal(req.fallbacks, "default");
      assert.deepEqual(req.betas, ["server-side-fallback-2026-07-01"]);
      assert.equal((req.output_config as { effort: string }).effort, "low");
      if (rewrite === "throw") throw new Error("simulated timeout");
      return JSON.stringify({ text: rewrite });
    }),
  });
  const base = handoverText(await app.floor("counter"));
  rewrite = base.split("\n")[0]!;
  const good = await app.handover("counter");
  assert.deepEqual(await good.json(), { text: rewrite, channel: "manager", posted: true, via: "claude" });
  const heading = rewrite;
  for (const bad of [`${heading} 999`, `${heading} mortimer`, "throw"]) {
    rewrite = bad;
    assert.deepEqual(await (await app.handover("counter")).json(), { text: base, channel: "manager", posted: true, via: "rules" });
  }
});

test("http: cap message length and limit each device independently", async (t) => {
  const app = await http(t);
  const message = { type: "message", channel: "manager", text: "🍵".repeat(300) };
  for (let i = 0; i < 20; i++) {
    assert.equal((await app.action(message)).status, 200);
  }
  assert.equal(Array.from((await app.floor()).messages[0]!.text).length, 280);
  assert.equal((await app.action(message)).status, 429);
  assert.equal((await app.handover()).status, 429);
  assert.equal((await app.action(message, "floor", "ROSIES", "device-two")).status, 200);
  assert.equal((await app.action({ type: "message", channel: "manager", text: 100 })).status, 400);
  assert.equal((await app.action({ type: "message-status", id: "m1", status: "seen" })).status, 403);
});

test("http: drafting never posts; only explicit send reaches the kitchen and severe conflicts remain blocked", async (t) => {
  const provider = bot();
  const app = await http(t, { telegram: provider.telegram });
  const draftResponse = await app.action({ type: "order", table: "1", seat: 1, dish: "salmon" });
  assert.equal(draftResponse.status, 200);
  const drafted = (await draftResponse.json()) as { floor: Floor; effects: unknown[] };
  assert.deepEqual(drafted.effects, []);
  assert.equal(drafted.floor.tables.find(table => table.id === "1")?.orders.at(-1)?.status, "draft");
  assert.equal(provider.calls.length, 0, "neither a ticket nor a Telegram message leaves a draft");
  await app.action({ type: "fire", table: "1" });
  await eventually(() => provider.calls.length === 1);
  assert.equal(provider.calls[0]?.body.chat_id, "-10010");
  assert.match(String(provider.calls[0]?.body.text), /Salmon/);
  await app.action({ type: "fire", table: "1" });
  assert.equal(provider.calls.length, 1, "a repeated send cannot fire the same line again");

  const response = await app.action({ type: "order", table: "4", seat: 2, dish: "chowder" });
  const conflict = (await response.json()) as { floor: Floor };
  const alert = conflict.floor.alerts.find(item => item.kind === "allergy" && item.table === "4")!;
  await app.action({ type: "ack", alert: alert.id });
  const blocked = (await (await app.action({ type: "fire", table: "4" })).json()) as { said: string; effects: unknown[] };
  assert.match(blocked.said, /severe allergen conflict/);
  assert.deepEqual(blocked.effects, []);
  assert.equal(provider.calls.length, 1, "acknowledgement does not approve a substitute or bypass the send block");
});

test("http: Seen stays open in handover until an explicit staff completion", async (t) => {
  const app = await http(t);
  await app.action({ type: "message", channel: "kitchen", table: "4", seat: 2, text: "Please check dairy in the soup" });
  const message = (await app.floor()).messages.find(item => item.dir === "out")!;
  app.rooms.act("ROSIES", "floor", { type: "message-status", id: message.id, status: "seen" }, true);
  assert.match(app.rooms.draftHandover("ROSIES", "floor", true), /follow-up still open: Please check dairy/);
  const completed = await app.action({ type: "resolve-message", id: message.id });
  assert.equal(completed.status, 200);
  assert.equal((await app.floor()).messages.find(item => item.id === message.id)?.resolved, true);
  assert.doesNotMatch(app.rooms.draftHandover("ROSIES", "floor", true), /follow-up still open: Please check dairy/);
});


test("live demo: Harbor Table team rooms keep fictional guest context without scripted receipts or replies", () => {
  let now=T0;
  const rooms=new Rooms(()=>now,["kitchen","manager"],"harbor-table");
  const start=rooms.floor("HARBOR-PRIVATE","floor",true);
  assert.equal(start.floor.venue.name,"Harbor Table");
  assert.equal(start.floor.tables.find(table=>table.id==="4")?.seats[1]?.name,"Dana Rivera");
  assert.deepEqual(start.floor.channels.map(channel=>channel.id),["kitchen","manager"],"unconfigured demo teams must not be offered as live destinations");
  assert.equal(start.floor.channels.find(channel=>channel.id==="manager")?.name,"Floor lead / Mei");
  rooms.act("HARBOR-PRIVATE","floor",{type:"message",channel:"kitchen",text:"Please check the soup"},true);
  now+=120_000;
  const after=rooms.floor("HARBOR-PRIVATE","floor",true).floor;
  assert.equal(after.messages.length,1,"only real provider/webhook events can acknowledge or reply");
  assert.equal(after.messages[0]?.status,"pending");
  assert.equal(rooms.floor("DEVICE-PRIVATE","floor",false).floor.venue.name,"Rosie's Diner","private legacy samples remain compatible");
  assert.equal(readEnv({OMOTENASHI_SCENARIO:"harbor-table"}).roomScenario,"harbor-table");
  assert.throws(()=>readEnv({OMOTENASHI_SCENARIO:"typo"}),/SCENARIO/);
});

test("Notion: venue-maintained descriptions and training tips reach the glasses dish card", () => {
  const rich=(text:string)=>({type:"rich_text",rich_text:[{plain_text:text}]});
  const row=pageToDish({id:"demo-salmon",properties:{
    Name:{type:"title",title:[{plain_text:"Grilled salmon plate"}]},
    Id:rich("salmon"),Description:rich("Lemon and seasonal vegetables"),
    Pairing:rich("Fresh lemonade"),Tip:rich("Check garnish and grill setup"),
  }});
  assert.equal(row?.dish.id,"salmon");
  assert.equal(row?.dish.description,"Lemon and seasonal vegetables");
  assert.equal(row?.dish.pairing,"Fresh lemonade");
  assert.equal(row?.dish.tip,"Check garnish and grill setup");
});

test("Notion: unknown and combined dietary tags reject the import instead of disappearing", () => {
  const row = (labels: string[]) => ({ id: "menu-row", properties: {
    Name: { type: "title", title: [{ plain_text: "Soup" }] },
    Allergens: { type: "multi_select", multi_select: labels.map(name => ({ name })) },
  } });
  assert.throws(() => pageToDish(row(["celery"])), /menu rejected/);
  assert.throws(() => pageToDish(row(["milk and egg"])), /menu rejected/);
  assert.deepEqual(pageToDish(row(["Milk", "Egg"]))?.dish.allergens, ["dairy", "egg"]);
});
