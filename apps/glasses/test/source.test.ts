import { strict as assert } from "node:assert";
import { test } from "node:test";
import { apply } from "../../../shared/engine";
import { CloudSource, SampleSource } from "../src/source";

test("Cloud reports Telegram only when this room is configured; absent metadata fails closed", async () => {
  const original = globalThis.fetch;
  const baseline = new SampleSource("counter", () => 60_000).floor();
  try {
    for (const telegram of [undefined, "unlinked", "dry-run", "configured"]) {
      globalThis.fetch = async () => Response.json({ floor: baseline, version: "1", ...(telegram ? { connection: { telegram } } : {}) });
      const source = await CloudSource.connect("https://test.invalid", "device", "counter", "TEST");
      assert.equal(source.link, telegram === "configured" ? "live" : "cloud");
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("Practice delivers pending -> sent -> seen, then may add a teammate reply", async () => {
  let now = 60_000;
  const source = new SampleSource("counter", () => now);
  const action = { type: "message", channel: "manager", text: "Can we fit two?" } as const;
  await source.act(action, apply(source.floor(), action, now).floor);
  const id = source.floor().messages[0]!.id;
  assert.equal(source.floor().messages[0]!.status, "pending");
  source.tick(now += 1_000);
  assert.equal(source.floor().messages.find((item) => item.id === id)!.status, "sent");
  source.tick(now += 4_000);
  assert.equal(source.floor().messages.find((item) => item.id === id)!.status, "seen");
  source.tick(now += 2_000);
  assert.equal(source.floor().messages[0]!.dir, "in");
  assert.equal(source.floor().messages[0]!.channel, "manager");
  source.tick(now += 1_000);
  assert.equal(source.floor().messages.filter((item) => item.text === "Got it, thanks.").length, 1);
  source.tick(now += 33_000);
  assert.ok(source.floor().messages.some((item) => item.from === "Ken"));
  assert.ok(source.floor().messages.some((item) => item.channel === "sake"));
});

test("Practice handover saves a manager message without posting externally", async () => {
  const source = new SampleSource("counter", () => 60_000);
  const result = await source.handover();
  assert.equal(result.channel, "manager");
  assert.equal(result.via, "rules");
  assert.equal(result.posted, false);
  assert.match(result.text, /Course 3\/14/);
  assert.equal(source.floor().messages[0]?.text, result.text);
  assert.equal(source.floor().messages[0]?.status, "pending");
});

test("Cloud handover POST uses the room and device headers, refreshes the floor, and does not retry the POST", async () => {
  const original = globalThis.fetch;
  const baseline = new SampleSource("counter", () => 60_000).floor();
  const added = apply(baseline, { type: "message", channel: "manager", text: "Handover" }, 60_000).floor;
  const calls: string[] = [];
  globalThis.fetch = async (url, options) => {
    calls.push(String(url));
    assert.equal(new Headers(options?.headers).get("X-Omotenashi-Room"), "DEMO");
    assert.equal(new Headers(options?.headers).get("X-Omotenashi-Device"), "device");
    if (String(url).includes("/api/handover")) {
      assert.equal(options?.method, "POST");
      assert.deepEqual(JSON.parse(String(options?.body)), {});
      return Response.json({ text: "Handover", channel: "manager", posted: true, via: "rules" });
    }
    return Response.json({ floor: added, version: "2" });
  };
  try {
    const source = new CloudSource("https://test.invalid", "device", "counter", baseline, "DEMO");
    assert.equal((await source.handover()).posted, true);
    assert.equal(source.floor().messages[0]?.text, "Handover");
    assert.deepEqual(calls, ["https://test.invalid/api/handover?mode=counter", "https://test.invalid/api/floor?mode=counter"]);
  } finally {
    globalThis.fetch = original;
  }
});
