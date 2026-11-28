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
import type { Action, Mode } from "../../../shared/contract.js";
import { routeUtterance } from "../../../shared/intents.js";
import type { ClaudeHandover } from "./connectors/claude.js";
import type { Telegram, TelegramUpdate } from "./connectors/telegram.js";
import { cleanText, telegramReceiver } from "./connectors/telegram-inbound.js";
import type { Rooms } from "./rooms.js";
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

export function createApp(deps: Deps): http.Server {
  const perIp = new RateLimit(300);
  const perDevice = new RateLimit(150);
  const voicePerDevice = new RateLimit(40);
  const messagesPerDevice = new RateLimit(20);
  const handoversPerDevice = new RateLimit(4);
  const poll = new AbortController();
  const receiveTelegram = telegramReceiver(deps.telegram, deps.rooms, deps.teamRoom, poll.signal);

  async function deliver(key: string, mode: Mode, team: boolean, result: ReturnType<Rooms["act"]>): Promise<boolean> {
    const outcomes = await Promise.all(result.effects.map(async (effect) => {
      let posted = false;
      try {
        posted = await deps.telegram.send(effect, key, team, result.floor);
      } catch {
        console.warn(`[telegram] Send failed for ${effect.kind}`);
      }
      if (effect.kind === "message") {
        const original = result.floor.messages.find((item) => item.id === effect.id);
        if (original) deps.rooms.updateDelivery(key, mode, original, posted ? "sent" : "failed");
      }
      return posted;
    }));
    return outcomes.some(Boolean);
  }

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "content-type, x-omotenashi-device, x-omotenashi-room");
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const ip = (deps.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim() : "") || req.socket.remoteAddress || "?";
    try {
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
        await receiveTelegram(JSON.parse((await readBody(req, MAX_JSON)).toString("utf8")) as TelegramUpdate);
        send(res, 200, { ok: true });
        return;
      }

      if (!perIp.allow(ip)) {
        send(res, 429, { error: "Too many requests" });
        return;
      }
      const device = String(req.headers["x-omotenashi-device"] ?? "");
      if (!DEVICE.test(device)) {
        send(res, 400, { error: "Missing X-Omotenashi-Device" });
        return;
      }
      if (!perDevice.allow(device)) {
        send(res, 429, { error: "Too many requests" });
        return;
      }
      const roomHeader = String(req.headers["x-omotenashi-room"] ?? "").toUpperCase();
      const shared = ROOM.test(roomHeader);
      const room = shared ? `room:${roomHeader}` : `device:${device}`;
      const team = shared && roomHeader === deps.teamRoom;
      const key = team ? roomHeader : room;
      const mode = modeOf(url);

      if (url.pathname === "/api/floor" && req.method === "GET") {
        send(res, 200, {
          ...deps.rooms.floor(key, mode, shared),
          connection: { telegram: team && deps.telegram.live ? "configured" : team ? "dry-run" : "unlinked" },
        });
        return;
      }
      if (url.pathname === "/api/reset" && req.method === "POST") {
        if (!shared) deps.rooms.reset(key, mode);
        send(res, 200, deps.rooms.floor(key, mode, shared));
        return;
      }
      if (url.pathname === "/api/action" && req.method === "POST") {
        const body = JSON.parse((await readBody(req, MAX_JSON)).toString("utf8")) as { action?: Action } | null;
        let action = body?.action;
        if (!action || typeof action !== "object" || typeof action.type !== "string") {
          send(res, 400, { error: "Missing action" });
          return;
        }
        if (action.type === "inbox" || action.type === "message-status") {
          send(res, 403, { error: "Server-only action" });
          return;
        }
        if (action.type === "message" || action.type === "note") {
          const text = cleanText(action.text);
          if (!text || (action.type === "message" && (typeof action.channel !== "string" || action.channel.length > 64))
            || (action.table !== undefined && (typeof action.table !== "string" || action.table.length > 32))
            || (action.seat !== undefined && (!Number.isSafeInteger(action.seat) || action.seat < 1))) {
            send(res, 400, { error: "Invalid message or note" });
            return;
          }
          if (action.type === "message" && !messagesPerDevice.allow(device)) {
            send(res, 429, { error: "Too many team messages" });
            return;
          }
          action = { ...action, text };
        }
        const result = deps.rooms.act(key, mode, action, shared);
        void deliver(key, mode, team, result);
        send(res, 200, result);
        return;
      }
      if (url.pathname === "/api/handover" && req.method === "POST") {
        const body: unknown = JSON.parse((await readBody(req, MAX_JSON)).toString("utf8"));
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          send(res, 400, { error: "Expected a JSON object" });
          return;
        }
        if (!messagesPerDevice.allow(device) || !handoversPerDevice.allow(device)) {
          send(res, 429, { error: "Too many handovers or team messages" });
          return;
        }
        const base = deps.rooms.draftHandover(key, mode, shared);
        const rewritten = await deps.claude.rewrite(base).catch(() => {
          console.warn("[claude] Handover rewrite failed; using the original");
          return null;
        });
        const text = rewritten ?? base;
        const channel = "manager";
        const result = deps.rooms.saveHandover(key, mode, text, shared);
        const posted = await deliver(key, mode, team, result);
        send(res, 200, { text, channel, posted, via: rewritten ? "claude" : "rules" });
        return;
      }
      if (url.pathname === "/api/voice" && req.method === "POST") {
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
      const status = (error as { status?: number }).status ?? (error instanceof SyntaxError ? 400 : 500);
      if (status >= 500) console.error("[http]", error);
      send(res, status, { error: status === 413 ? "Too large" : status === 400 ? "Bad request" : "Server error" });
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
