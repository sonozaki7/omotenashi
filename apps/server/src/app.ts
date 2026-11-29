// Omotenashi Cloud: one small HTTP server, no framework.
//
//   GET  /api/health
//   GET  /api/floor?mode=floor|counter          the floor for this device (or its room)
//   POST /api/action?mode=  {"action": {...}}   apply one action; route its effects
//   POST /api/voice?mode=&purpose=ptt|room      raw PCM in, {text} out; audio discarded
//   POST /api/reset?mode=                        restart a private sample
//   POST /api/handover?mode=                     draft and send the manager a shift handover
//   POST /api/telegram                           Telegram webhook (team replies and buttons)
//
// Headers: X-Omotenashi-Device (required, an opaque id), X-Omotenashi-Room (optional team code).

import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { ALLERGENS, type Action, type Dish, type Mode, type Table } from "../../../shared/contract.js";
import { routeUtterance } from "../../../shared/intents.js";
import type { ClaudeHandover } from "./connectors/claude.js";
import type { Telegram, TelegramUpdate } from "./connectors/telegram.js";
import { cleanText, telegramReceiver } from "./connectors/telegram-inbound.js";
import { validateAction } from "./action-validator.js";
import { InvalidRoomActionError, RequestConflictError, RoomVersionConflictError, type Rooms, type RoomRequestOptions, type VenueSetup } from "./rooms.js";
import { handleProductNode, type ProductRuntime } from "./product/runtime.js";
import type { Transcriber } from "./voice/whisper.js";

export interface Deps {
  rooms: Rooms;
  telegram: Telegram;
  claude: ClaudeHandover;
  whisper: Transcriber;
  /** The only room the Telegram groups and other connectors can feed. */
  teamRoom?: string;
  telegramPoll?: boolean;
  telegramSecret?: string;
  trustProxy?: boolean;
  product?: ProductRuntime;
  version: string;
}

const MAX_JSON = 64 * 1024;
const MAX_AUDIO = 16_000 * 2 * 30; // 30 s of 16 kHz s16le

/** A sliding one-minute window per key. */
export class RateLimit {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly limit: number, private readonly clock: () => number = Date.now) {}
  allow(key: string): boolean {
    const now = this.clock();
    const recent = (this.hits.get(key) ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 20_000) this.hits.clear();
    return true;
  }
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw Object.assign(new Error("Body too large"), { status: 413 });
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

function modeOf(url: URL): Mode {
  return url.searchParams.get("mode") === "counter" ? "counter" : "floor";
}

const DEVICE = /^[A-Za-z0-9_-]{6,64}$/;
const ROOM = /^[A-Z0-9-]{3,24}$/;

function checkSecret(value: unknown, secret: string | undefined): boolean {
  if (typeof value !== "string" || !secret) return false;
  const actual = Buffer.from(value);
  const expected = Buffer.from(secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function loopback(address: string | undefined): boolean {
  const value = String(address ?? "").replace(/^::ffff:/, "");
  return value === "127.0.0.1" || value === "::1";
}

interface VenueContext {
  workspace: string;
  accountId: string;
  role: "owner" | "staff";
  accessPlan: string;
}

type VenueAuthResult = { ok: true; venue: VenueContext } | { ok: false; status: number; error: string };

function authenticateVenue(deps: Deps, req: http.IncomingMessage): VenueAuthResult | undefined {
  const rawWorkspace = req.headers["x-product-workspace"];
  if (rawWorkspace === undefined) return undefined;
  const workspace = String(rawWorkspace).trim();
  if (!workspace || workspace.length > 200) return { ok: false, status: 400, error: "Invalid venue workspace" };
  if (!deps.product) return { ok: false, status: 503, error: "Venue access is not configured" };
  const token = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(String(req.headers.authorization ?? ""))?.[1];
  const account = token ? deps.product.core.authenticateSession(token) : null;
  if (!account) return { ok: false, status: 401, error: "Sign in to continue" };
  const role = deps.product.core.workspaceRole(account.id, workspace);
  if (!role) return { ok: false, status: 403, error: "You do not have access to this venue" };
  const access = deps.product.core.getAccess(account.id, "omotenashi", workspace);
  return { ok: true, venue: { workspace, accountId: account.id, role, accessPlan: String(access.planId) } };
}

function requestIdOf(req: http.IncomingMessage): string | undefined {
  const value = String(req.headers["x-idempotency-key"] ?? "").trim();
  return value || undefined;
}

function invalidRequestId(req: http.IncomingMessage): boolean {
  return String(req.headers["x-idempotency-key"] ?? "").trim().length > 128;
}

function expectedVersionOf(req: http.IncomingMessage): string | undefined {
  const value = String(req.headers["if-match"] ?? "").trim();
  if (!value) return undefined;
  const unquoted = value.replace(/^W\//, "").replace(/^\"|\"$/g, "");
  return /^\d+$/.test(unquoted) ? unquoted : undefined;
}

function actorFor(device: string, venue: VenueContext | undefined, requestId: string | undefined): RoomRequestOptions["actor"] {
  return venue
    ? { actorId: venue.accountId, actorType: "staff", source: "http", requestId, role: venue.role, workspace: venue.workspace }
    : { actorId: device, actorType: "device", source: "http", requestId };
}

function validateHttpAction(value: unknown) {
  const candidate = value && typeof value === "object" && !Array.isArray(value) &&
    ((value as { type?: unknown }).type === "message" || (value as { type?: unknown }).type === "note") &&
    typeof (value as { text?: unknown }).text === "string" && Boolean((value as { text: string }).text) && Array.from((value as { text: string }).text).length <= 280
    ? { ...(value as Record<string, unknown>), text: "x" }
    : value;
  const checked = validateAction<Action>(candidate);
  return checked.ok ? { ok: true as const, action: value as Action } : checked;
}

function venueSetup(value: unknown): { ok: true; setup: VenueSetup } | { ok: false; error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "Expected a JSON object" };
  const body = value as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const section = typeof body.section === "string" && body.section.trim() ? body.section.trim() : "Floor";
  if (!name || name.length > 120 || section.length > 80) return { ok: false, error: "Venue name and section are required" };
  const rawTables = body.tables;
  const rawMenu = body.menu;
  const rawGuide = body.serviceGuide;
  if (!Array.isArray(rawTables) || rawTables.length > 100 || !Array.isArray(rawMenu) || rawMenu.length > 500
    || (rawGuide !== undefined && (!Array.isArray(rawGuide) || rawGuide.length > 100))) return { ok: false, error: "Tables, menu, and service guide have invalid sizes" };
  const tables: Table[] = [];
  for (const item of rawTables) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return { ok: false, error: "Each table must be an object" };
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const label = typeof row.label === "string" ? row.label.trim() : id;
    const capacity = row.capacity;
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id) || !label || label.length > 80 || !Number.isSafeInteger(capacity) || Number(capacity) < 1 || Number(capacity) > 50) return { ok: false, error: "Each table needs a valid id, label, and capacity" };
    if (tables.some((table) => table.id === id)) return { ok: false, error: "Table ids must be unique" };
    tables.push({ id, label, shape: "square", capacity: Number(capacity), state: "open", seats: [], orders: [], requests: [] });
  }
  const menu: Dish[] = [];
  const stations = new Set(["grill", "fry", "cold", "bar", "pastry", "sushi"]);
  const sections = new Set(["drinks", "starters", "mains", "sides", "dessert", "course"]);
  const allergensAllowed = new Set(ALLERGENS);
  for (const item of rawMenu) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return { ok: false, error: "Each menu item must be an object" };
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const itemName = typeof row.name === "string" ? row.name.trim() : "";
    const short = typeof row.short === "string" ? row.short.trim() : itemName;
    const allergens = row.allergens;
    const station = row.station;
    const itemSection = row.section;
    if (!id || id.length > 80 || !itemName || itemName.length > 160 || !short || short.length > 80
      || !Array.isArray(allergens) || allergens.some((allergen) => typeof allergen !== "string" || !allergensAllowed.has(allergen as typeof ALLERGENS[number]))
      || typeof station !== "string" || !stations.has(station) || typeof itemSection !== "string" || !sections.has(itemSection)) return { ok: false, error: "Each menu item is missing a valid field" };
    if (menu.some((dish) => dish.id === id)) return { ok: false, error: "Menu ids must be unique" };
    menu.push({ id, name: itemName, short, allergens: allergens as Dish["allergens"], station: station as Dish["station"], section: itemSection as Dish["section"] });
  }
  const serviceGuide = (rawGuide ?? []).map((item) => typeof item === "string" ? item.trim() : "");
  if (serviceGuide.some((item) => !item || item.length > 500)) return { ok: false, error: "Service guide entries must be non-empty and short" };
  return { ok: true, setup: { name, section, tables, menu, serviceGuide } };
}

export function createApp(deps: Deps): http.Server {
  const perIp = new RateLimit(300);
  const perDevice = new RateLimit(150);
  const voicePerDevice = new RateLimit(40);
  const messagesPerDevice = new RateLimit(20);
  const handoversPerDevice = new RateLimit(4);
  const poll = new AbortController();
  const receiveTelegram = telegramReceiver(deps.telegram, deps.rooms, deps.teamRoom, poll.signal);

  async function deliver(key: string, mode: Mode, team: boolean, result: ReturnType<Rooms["act"]>, requestId?: string): Promise<boolean> {
    // A retry can return the durable cached result. Mark it before any network
    // call so two concurrent retries cannot post the same logical operation.
    if (!deps.rooms.shouldDeliver(requestId, key, mode)) return false;
    if (!deps.rooms.markDelivered(requestId, key, mode)) return false;
    const outcomes = await Promise.all(result.effects.map(async (effect) => {
      let posted = false;
      try {
        posted = await deps.telegram.send(effect, key, team, result.floor);
      } catch {
        console.warn(`[telegram] Send failed for ${effect.kind}`);
      }
      if (effect.kind === "message") {
        const original = result.floor.messages.find((item) => item.id === effect.id);
        if (original) deps.rooms.updateDelivery(key, mode, original, posted ? "sent" : "failed", {
          requestId: requestId ? `${requestId}:delivery` : undefined,
          actor: { actorId: "telegram", actorType: "connector", source: "telegram", requestId },
        });
      }
      return posted;
    }));
    const posted = outcomes.some(Boolean);
    deps.rooms.finishDelivery(requestId, key, mode, !team || result.effects.length === 0 || posted);
    return posted;
  }

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "content-type, authorization, x-product-workspace, x-omotenashi-device, x-omotenashi-room, x-idempotency-key, idempotency-key, if-match");
    res.setHeader("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const socketIp = req.socket.remoteAddress || "?";
    // Only a local reverse proxy may supply the client address. Prefer the
    // proxy's single-valued X-Real-IP header; never trust a caller's leftmost
    // X-Forwarded-For value.
    const ip = deps.trustProxy && loopback(socketIp) ? String(req.headers["x-real-ip"] ?? "").trim() || socketIp : socketIp;
    try {
      if (deps.product && await handleProductNode(deps.product, req, res, ip)) return;
      const venueAuth = authenticateVenue(deps, req);
      if (venueAuth && !venueAuth.ok) {
        send(res, venueAuth.status, { error: venueAuth.error });
        return;
      }
      const venue = venueAuth?.ok ? venueAuth.venue : undefined;
      if (url.pathname === "/api/health") {
        send(res, 200, { ok: true, version: deps.version, rooms: deps.rooms.size, telegram: deps.teamRoom && deps.telegram.live ? "live" : "dry-run", claude: deps.claude.enabled });
        return;
      }
      if (url.pathname === "/api/telegram" && req.method === "POST") {
        if (deps.telegramPoll) {
          send(res, 409, { error: "Polling enabled" });
          return;
        }
        if (!checkSecret(req.headers["x-telegram-bot-api-secret-token"], deps.telegramSecret)) {
          send(res, 401, { error: "bad secret" });
          return;
        }
        const update = JSON.parse((await readBody(req, MAX_JSON)).toString("utf8")) as TelegramUpdate;
        const updateId = typeof update.update_id === "number" && Number.isSafeInteger(update.update_id)
          ? `telegram:${update.update_id}`
          : typeof update.callback_query?.id === "string" ? `telegram:callback:${update.callback_query.id}` : undefined;
        if (updateId) await deps.rooms.withTrustedRequestId(updateId, () => receiveTelegram(update));
        else await receiveTelegram(update);
        send(res, 200, { ok: true });
        return;
      }

      if (!perIp.allow(ip)) {
        send(res, 429, { error: "Too many requests" });
        return;
      }
      const suppliedDevice = String(req.headers["x-omotenashi-device"] ?? "");
      const device = suppliedDevice || (venue ? `account-${venue.accountId}` : "");
      if (!DEVICE.test(device)) {
        send(res, 400, { error: "Missing X-Omotenashi-Device" });
        return;
      }
      if (!perDevice.allow(device)) {
        send(res, 429, { error: "Too many requests" });
        return;
      }
      const roomHeader = String(req.headers["x-omotenashi-room"] ?? "").toUpperCase();
      // A configured owner-demo code is the only legacy shared code. A real
      // venue is always keyed by the authenticated workspace, never by a
      // client-selected room header.
      const shared = Boolean(venue) || (ROOM.test(roomHeader) && roomHeader === deps.teamRoom);
      const team = !venue && shared && roomHeader === deps.teamRoom;
      const key = venue ? `venue:${venue.workspace}` : team ? roomHeader : `device:${device}`;
      const mode = modeOf(url);

      if (url.pathname === "/api/venue/setup" && req.method === "POST") {
        if (!venue) {
          send(res, 401, { error: "Authenticate a venue workspace first" });
          return;
        }
        if (venue.role !== "owner") {
          send(res, 403, { error: "Only the venue owner can change venue setup" });
          return;
        }
        if (venue.accessPlan !== "venue") {
          send(res, 403, { error: "A paid venue plan is required for live venue setup", code: "VENUE_PLAN_REQUIRED" });
          return;
        }
        const requestId = requestIdOf(req);
        if (invalidRequestId(req)) {
          send(res, 400, { error: "X-Idempotency-Key must be at most 128 characters" });
          return;
        }
        if (!requestId) {
          send(res, 400, { error: "X-Idempotency-Key is required for venue writes" });
          return;
        }
        const ifMatch = String(req.headers["if-match"] ?? "").trim();
        if (ifMatch && !expectedVersionOf(req)) {
          send(res, 400, { error: "If-Match must contain a room version" });
          return;
        }
        const setup = venueSetup(JSON.parse((await readBody(req, MAX_JSON)).toString("utf8")));
        if (!setup.ok) {
          send(res, 400, { error: setup.error });
          return;
        }
        const result = deps.rooms.configureVenue(key, setup.setup, {
          shared: true,
          requestId,
          expectedVersion: expectedVersionOf(req),
          actor: actorFor(device, venue, requestId),
        });
        send(res, 200, { workspace: venue.workspace, version: result.version, setup: setup.setup, floor: result.floor });
        return;
      }
      if ((url.pathname === "/api/venue/summary" || url.pathname === "/api/venue/shift") && req.method === "GET") {
        if (!venue) {
          send(res, 401, { error: "Authenticate a venue workspace first" });
          return;
        }
        if (venue.accessPlan !== "venue") {
          send(res, 403, { error: "A paid venue plan is required for live venue reads", code: "VENUE_PLAN_REQUIRED" });
          return;
        }
        const current = deps.rooms.floor(key, mode, true);
        if (url.pathname === "/api/venue/shift") {
          send(res, 200, { workspace: venue.workspace, version: current.version, text: deps.rooms.draftHandover(key, mode, { shared: true, actor: actorFor(device, venue, undefined) }) });
        } else {
          send(res, 200, { workspace: venue.workspace, version: current.version, venue: current.floor.venue, tables: current.floor.tables, alerts: current.floor.alerts, channels: current.floor.channels });
        }
        return;
      }
      if (url.pathname === "/api/floor" && req.method === "GET") {
        if (venue && venue.accessPlan !== "venue") {
          send(res, 403, { error: "A paid venue plan is required for live venue reads", code: "VENUE_PLAN_REQUIRED" });
          return;
        }
        send(res, 200, {
          ...deps.rooms.floor(key, mode, shared),
          connection: { telegram: team && deps.telegram.live ? "configured" : team ? "dry-run" : "unlinked" },
        });
        return;
      }
      if (url.pathname === "/api/reset" && req.method === "POST") {
        if (venue && venue.accessPlan !== "venue") {
          send(res, 403, { error: "A paid venue plan is required for live venue actions", code: "VENUE_PLAN_REQUIRED" });
          return;
        }
        const requestId = requestIdOf(req);
        if (invalidRequestId(req)) {
          send(res, 400, { error: "X-Idempotency-Key must be at most 128 characters" });
          return;
        }
        if (venue && !requestId) {
          send(res, 400, { error: "X-Idempotency-Key is required for venue writes" });
          return;
        }
        const ifMatch = String(req.headers["if-match"] ?? "").trim();
        if (ifMatch && !expectedVersionOf(req)) {
          send(res, 400, { error: "If-Match must contain a room version" });
          return;
        }
        if (!shared || venue) deps.rooms.reset(key, mode, {
          shared,
          requestId,
          expectedVersion: expectedVersionOf(req),
          actor: actorFor(device, venue, requestId),
        });
        send(res, 200, deps.rooms.floor(key, mode, shared));
        return;
      }
      if (url.pathname === "/api/action" && req.method === "POST") {
        if (venue && venue.accessPlan !== "venue") {
          send(res, 403, { error: "A paid venue plan is required for live venue actions", code: "VENUE_PLAN_REQUIRED" });
          return;
        }
        const body = JSON.parse((await readBody(req, MAX_JSON)).toString("utf8")) as { action?: unknown } | null;
        const raw = body?.action;
        const candidate = raw && typeof raw === "object" && !Array.isArray(raw) && (raw as { type?: unknown }).type === "message"
          ? { ...(raw as Record<string, unknown>), text: cleanText((raw as { text?: unknown }).text) }
          : raw;
        if (candidate && typeof candidate === "object" && !Array.isArray(candidate)
          && ((candidate as { type?: unknown }).type === "inbox" || (candidate as { type?: unknown }).type === "message-status")) {
          send(res, 403, { error: "Server-only action" });
          return;
        }
        const checked = validateHttpAction(candidate);
        if (!checked.ok) {
          send(res, 400, { error: "Invalid action", details: checked.errors });
          return;
        }
        const action = checked.action;
        if (action.type === "message" && !messagesPerDevice.allow(device)) {
          send(res, 429, { error: "Too many team messages" });
          return;
        }
        const requestId = requestIdOf(req);
        if (invalidRequestId(req)) {
          send(res, 400, { error: "X-Idempotency-Key must be at most 128 characters" });
          return;
        }
        if (venue && !requestId) {
          send(res, 400, { error: "X-Idempotency-Key is required for venue writes" });
          return;
        }
        const ifMatch = String(req.headers["if-match"] ?? "").trim();
        if (ifMatch && !expectedVersionOf(req)) {
          send(res, 400, { error: "If-Match must contain a room version" });
          return;
        }
        const result = deps.rooms.act(key, mode, action, {
          shared,
          requestId,
          expectedVersion: expectedVersionOf(req),
          actor: actorFor(device, venue, requestId),
        });
        void deliver(key, mode, team, result, requestId);
        send(res, 200, result);
        return;
      }
      if (url.pathname === "/api/handover" && req.method === "POST") {
        if (venue && venue.accessPlan !== "venue") {
          send(res, 403, { error: "A paid venue plan is required for live venue actions", code: "VENUE_PLAN_REQUIRED" });
          return;
        }
        const body: unknown = JSON.parse((await readBody(req, MAX_JSON)).toString("utf8"));
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          send(res, 400, { error: "Expected a JSON object" });
          return;
        }
        if (!messagesPerDevice.allow(device) || !handoversPerDevice.allow(device)) {
          send(res, 429, { error: "Too many handovers or team messages" });
          return;
        }
        const requestId = requestIdOf(req);
        if (invalidRequestId(req)) {
          send(res, 400, { error: "X-Idempotency-Key must be at most 128 characters" });
          return;
        }
        if (venue && !requestId) {
          send(res, 400, { error: "X-Idempotency-Key is required for venue writes" });
          return;
        }
        const ifMatch = String(req.headers["if-match"] ?? "").trim();
        if (ifMatch && !expectedVersionOf(req)) {
          send(res, 400, { error: "If-Match must contain a room version" });
          return;
        }
        const request: RoomRequestOptions = {
          shared,
          requestId,
          expectedVersion: expectedVersionOf(req),
          actor: actorFor(device, venue, requestId),
        };
        const base = deps.rooms.draftHandover(key, mode, request);
        const rewritten = await deps.claude.rewrite(base).catch(() => {
          console.warn("[claude] Handover rewrite failed; using the original");
          return null;
        });
        const text = rewritten ?? base;
        const channel = "manager";
        const result = deps.rooms.saveHandover(key, mode, text, request);
        const posted = await deliver(key, mode, team, result, requestId);
        send(res, 200, { text, channel, posted, via: rewritten ? "claude" : "rules" });
        return;
      }
      if (url.pathname === "/api/voice" && req.method === "POST") {
        if (venue && venue.accessPlan !== "venue") {
          send(res, 403, { error: "A paid venue plan is required for live venue voice", code: "VENUE_PLAN_REQUIRED" });
          return;
        }
        if (!voicePerDevice.allow(device)) {
          send(res, 429, { error: "Too many voice requests" });
          return;
        }
        const audio = await readBody(req, MAX_AUDIO);
        let text = await deps.whisper.transcribe(audio);
        // The glasses choose whether to send or save. For the open room mic, do not return small talk.
        if (url.searchParams.get("purpose") === "room" && text) {
          const { floor } = deps.rooms.floor(key, mode, shared);
          const table = url.searchParams.get("table") ?? undefined;
          const seatValue = Number(url.searchParams.get("seat"));
          const seat = Number.isSafeInteger(seatValue) && seatValue > 0 ? seatValue : undefined;
          if (routeUtterance(text, floor, { table, seat }).kind === "ignore") text = "";
        }
        send(res, 200, { text });
        return;
      }
      send(res, 404, { error: "Not found" });
    } catch (error) {
      const status = error instanceof RoomVersionConflictError || error instanceof RequestConflictError ? 409
        : error instanceof InvalidRoomActionError || error instanceof SyntaxError ? 400
        : (error as { status?: number }).status ?? 500;
      if (status >= 500) console.error("[http]", error);
      send(res, status, {
        error: status === 413 ? "Too large" : status === 400 ? "Bad request" : status === 409 ? "Conflict" : "Server error",
        ...(error instanceof InvalidRoomActionError ? { details: error.errors } : {}),
      });
    } finally {
      // Route, status and time only: never bodies, transcripts or ids in full.
      console.info(`[http] ${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`);
    }
  });

  server.once("listening", () => {
    if (deps.telegramPoll && deps.telegram.live && deps.teamRoom) {
      void deps.telegram.poll(receiveTelegram, poll.signal);
    }
  });
  server.once("close", () => poll.abort());
  return server;
}
