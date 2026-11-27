// Omotenashi Cloud: one small HTTP server, no framework.
//
//   GET  /api/health
//   GET  /api/floor?mode=floor|counter          the floor for this device (or its room)
//   POST /api/action?mode=  {"action": {...}}   apply one action; the kitchen hears the effects
//   POST /api/voice?mode=&purpose=ptt|room      raw PCM in, {text, intent?} out; audio discarded
//   POST /api/reset?mode=                        restart a private sample
//   POST /api/telegram                           Telegram webhook (kitchen replies and buttons)
//
// Headers: X-Omotenashi-Device (required, an opaque id), X-Omotenashi-Room (optional team code).

import http from "node:http";
import type { Action, Mode } from "../../../shared/contract.js";
import { parseIntent, validateAction, type Intent } from "../../../shared/intents.js";
import type { ClaudeIntents } from "./connectors/claude.js";
import { callbackAction, kitchenAction, type Telegram } from "./connectors/telegram.js";
import type { Rooms } from "./rooms.js";
import type { Transcriber } from "./voice/whisper.js";

export interface Deps {
  rooms: Rooms;
  telegram: Telegram;
  claude: ClaudeIntents;
  whisper: Transcriber;
  /** The team room the Telegram group and the connectors feed. */
  kitchenRoom?: string;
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

export function createApp(deps: Deps): http.Server {
  const perIp = new RateLimit(300);
  const perDevice = new RateLimit(150);
  const voicePerDevice = new RateLimit(40);

  deps.rooms.onEffects = (room, effects) => {
    // Only the team room talks to the kitchen group; private samples stay private (dry-run log only).
    if (room === deps.kitchenRoom) void deps.telegram.send(effects, room).catch((error) => console.warn("[telegram]", String(error)));
  };

  return http.createServer(async (req, res) => {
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
        send(res, 200, { ok: true, version: deps.version, rooms: deps.rooms.size, telegram: deps.telegram.live ? "live" : "dry-run", claude: deps.claude.enabled });
        return;
      }
      if (url.pathname === "/api/telegram" && req.method === "POST") {
        if (deps.telegramSecret && req.headers["x-telegram-bot-api-secret-token"] !== deps.telegramSecret) {
          send(res, 401, { error: "bad secret" });
          return;
        }
        const update = JSON.parse((await readBody(req, MAX_JSON)).toString("utf8")) as {
          message?: { text?: string };
          callback_query?: { id: string; data?: string };
        };
        const room = deps.kitchenRoom;
        if (room && update.callback_query?.data) {
          const result = callbackAction(update.callback_query.data);
          if (result?.action && result.room === room) {
            deps.rooms.act(room, "floor", result.action, true);
          }
          await deps.telegram.answerCallback(update.callback_query.id, result?.answer ?? "OK").catch(() => undefined);
        } else if (room && update.message?.text) {
          for (const mode of ["floor", "counter"] as const) {
            const { floor } = deps.rooms.floor(room, mode, true);
            const action = kitchenAction(update.message.text, floor);
            if (action) deps.rooms.act(room, mode, action, true);
          }
        }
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
      const key = shared && roomHeader === deps.kitchenRoom ? deps.kitchenRoom : room;
      const mode = modeOf(url);

      if (url.pathname === "/api/floor" && req.method === "GET") {
        send(res, 200, deps.rooms.floor(key, mode, shared));
        return;
      }
      if (url.pathname === "/api/reset" && req.method === "POST") {
        if (!shared) deps.rooms.reset(key, mode);
        send(res, 200, deps.rooms.floor(key, mode, shared));
        return;
      }
      if (url.pathname === "/api/action" && req.method === "POST") {
        const body = JSON.parse((await readBody(req, MAX_JSON)).toString("utf8")) as { action?: Action };
        const action = body.action;
        if (!action || typeof action !== "object" || typeof action.type !== "string") {
          send(res, 400, { error: "Missing action" });
          return;
        }
        send(res, 200, deps.rooms.act(key, mode, action, shared));
        return;
      }
      if (url.pathname === "/api/voice" && req.method === "POST") {
        if (!voicePerDevice.allow(device)) {
          send(res, 429, { error: "Too many voice requests" });
          return;
        }
        const audio = await readBody(req, MAX_AUDIO);
        const text = await deps.whisper.transcribe(audio);
        // Room-mic utterances are routed on the glasses (most are dropped there); only push-to-talk,
        // which is a deliberate command, may use Claude when the rules fall back to a note.
        let intent: Intent | null = null;
        if (url.searchParams.get("purpose") !== "room" && text) {
          const { floor } = deps.rooms.floor(key, mode, shared);
          const table = url.searchParams.get("table") ?? undefined;
          const seatValue = Number(url.searchParams.get("seat"));
          const seat = Number.isInteger(seatValue) && seatValue > 0 ? seatValue : undefined;
          intent = parseIntent(text, floor, { ...(table ? { table } : {}), ...(seat ? { seat } : {}) });
          if ((!intent || intent.via === "note") && deps.claude.enabled) {
            const placed = await deps.claude.place(text, floor, table).catch((error) => {
              console.warn("[claude]", String(error));
              return null;
            });
            const action = placed ? validateAction(placed.action, floor) : null;
            if (placed && action) intent = { action, confirm: placed.confirm, via: "claude" };
          }
        }
        send(res, 200, { text, intent });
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
}
