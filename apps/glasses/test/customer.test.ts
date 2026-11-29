import { strict as assert } from "node:assert";
import { test } from "node:test";
import { apply } from "../../../shared/engine";
import { CloudSource, SampleSource } from "../src/source";
import { paginateText, createPersonalReader } from "../src/personal-reader";
import { trustedCustomerApiBase } from "../src/customer-panel";

test("customer API destinations cannot be replaced by a link or old demo preference", () => {
  const trusted = "https://omotenashi-api.qolso.com";
  assert.equal(trustedCustomerApiBase("omotenashi", "https://attacker.invalid", "https://omotenashi.qolso.com/app/"), trusted);
  assert.equal(trustedCustomerApiBase("omotenashi", "http://127.0.0.1:9999", "https://omotenashi.qolso.com/app/"), trusted);
  assert.equal(trustedCustomerApiBase("omotenashi", "https://omotenashi-api.qolso.com.attacker.invalid", "https://omotenashi.qolso.com/app/"), trusted);
  assert.equal(trustedCustomerApiBase("omotenashi", "http://127.0.0.1:9999", "http://127.0.0.1:4173/"), "http://127.0.0.1:9999");
});

test("phone page changes and glasses gestures share the displayed page", () => {
  const pages = ["Page one", "Page two", "Page three"];
  let phoneIndex = 0;
  let drawn = "";
  const reader = createPersonalReader(hud => { drawn = hud.text.find(box => box.name === "reader-page")!.content; });
  reader.open(pages, "Notes", {
    next() { phoneIndex = Math.min(2, phoneIndex + 1); reader.setPage?.(phoneIndex); },
    previous() { phoneIndex = Math.max(0, phoneIndex - 1); reader.setPage?.(phoneIndex); },
    close() { reader.close(); },
  });
  phoneIndex = 1; reader.setPage?.(phoneIndex);
  assert.equal(drawn, "Page two");
  reader.handle("down");
  assert.equal(phoneIndex, 2); assert.equal(drawn, "Page three");
  phoneIndex = 0; reader.setPage?.(phoneIndex);
  assert.equal(drawn, "Page one");
  reader.handle("double"); assert.equal(reader.active, false);
});

test("personal reader pagination keeps Unicode text and does not invent a translation", () => {
  const text = "注文: 鮭寿司\nAllergens: none stated\n見せる前に確認";
  const pages = paginateText(text, 12);
  assert.equal(pages.join(" ").replace(/\s+/gu, " "), text.replace(/\s+/gu, " "));
  assert.ok(pages.some((page) => page.includes("鮭寿司")));
  assert.ok(pages.some((page) => page.includes("見せる前に確認")));
});

test("customer team CloudSource sends bearer/workspace headers and one stable write key", async () => {
  const original = globalThis.fetch;
  const baseline = new SampleSource("floor", () => 60_000).floor();
  const action = { type: "note", text: "Own menu note" } as const;
  const optimistic = apply(baseline, action, 60_000).floor;
  const calls: Array<{ url: string; method: string; headers: Headers }> = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), method: options?.method ?? "GET", headers: new Headers(options?.headers) });
    if (options?.method === "POST") return Response.json({ floor: optimistic, version: "2" });
    return Response.json({ floor: baseline, version: "1", connection: { telegram: "unlinked" } });
  };
  try {
    const source = await CloudSource.connect("https://test.invalid", "device", "floor", undefined, { token: "customer-session-token-1234567890", workspaceId: "venue-1" });
    assert.equal(calls[0]?.headers.get("Authorization"), "Bearer customer-session-token-1234567890");
    assert.equal(calls[0]?.headers.get("X-Product-Workspace"), "venue-1");
    assert.equal(calls[0]?.headers.get("X-Omotenashi-Room"), null);
    await source.act(action, optimistic);
    const write = calls.find((call) => call.method === "POST");
    assert.ok(write);
    assert.match(write.url, /workspace=venue-1/);
    assert.equal(write.headers.get("Authorization"), "Bearer customer-session-token-1234567890");
    assert.equal(write.headers.get("If-Match"), "1");
    assert.match(write.headers.get("X-Idempotency-Key") ?? "", /^action-/);
  } finally {
    globalThis.fetch = original;
  }
});

test("customer team action timeout refreshes but never reposts an unknown write", async () => {
  const original = globalThis.fetch;
  const baseline = new SampleSource("floor", () => 60_000).floor();
  const action = { type: "note", text: "Do not duplicate" } as const;
  const optimistic = apply(baseline, action, 60_000).floor;
  let posts = 0;
  globalThis.fetch = async (_url, options) => {
    if (options?.method === "POST") {
      posts += 1;
      throw new Error("network timeout after acceptance");
    }
    return Response.json({ floor: optimistic, version: "2" });
  };
  try {
    const source = await CloudSource.connect("https://test.invalid", "device", "floor", undefined, { token: "customer-session-token-1234567890", workspaceId: "venue-1" });
    await assert.rejects(source.act(action, optimistic));
    assert.equal(posts, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("stopping a cloud source prevents an old in-flight poll replacing the new account view", async () => {
  const originalFetch = globalThis.fetch;
  const originalInterval = globalThis.setInterval;
  const floor = new SampleSource("floor").floor();
  let tick: (() => void) | undefined;
  let finish: ((response: Response) => void) | undefined;
  let calls = 0;
  globalThis.setInterval = ((callback: () => void) => { tick = callback; return 0; }) as unknown as typeof setInterval;
  globalThis.fetch = async () => {
    if (++calls === 1) return Response.json({ floor, version: "1" });
    return new Promise<Response>(done => { finish = done; });
  };
  try {
    const source = await CloudSource.connect("https://test.invalid", "device-test", "floor");
    let updates = 0;
    source.start(() => { updates++; });
    tick?.();
    source.stop();
    finish?.(Response.json({ floor, version: "2" }));
    await new Promise(done => setTimeout(done, 0));
    assert.equal(updates, 0);
  } finally { globalThis.fetch = originalFetch; globalThis.setInterval = originalInterval; }
});
