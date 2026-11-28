import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Action, Effect, Floor, Mode } from "../../../../shared/contract.js";
import { tableById } from "../../../../shared/engine.js";
import { findDish, normalize } from "../../../../shared/intents.js";

export type Fetch = typeof fetch;

const ICON: Record<Effect["kind"], string> = {
  ticket: "🧾",
  fire: "🔥",
  allergy: "⚠️",
  out: "🚫",
  swap: "🔁",
  course: "🍣",
  note: "📝",
  message: "💬",
};

export interface OutMessage {
  text: string;
  buttons: { text: string; data: string }[];
}

export function formatEffect(effect: Effect, room: string, floor?: Floor, ack?: string): OutMessage {
  const message = effect.kind === "message" ? floor?.messages.find((item) => item.id === effect.id) : undefined;
  const buttons: OutMessage["buttons"] = [];
  let text = escapeHtml(effect.text);
  if (message && floor) {
    const table = tableById(floor, message.table);
    const where = [
      floor.venue.name,
      floor.venue.section,
      ...(message.table && message.table !== "counter" ? [`Table ${table?.label ?? message.table}`] : []),
      ...(message.seat === undefined ? [] : [`Seat ${message.seat}`]),
    ].join(" · ");
    const wearer = floor.mode === "counter" ? "Chef" : "Server";
    text = `<b>${escapeHtml(`${wearer} · ${where}`)}</b>\n${text}`;
    if (ack) buttons.push({ text: "Seen", data: `seen:${ack}` }, { text: "On it", data: `on:${ack}` });
  }
  if ((effect.kind === "ticket" || effect.kind === "fire") && effect.table) {
    buttons.push({ text: `✅ Up T${effect.table}`, data: `up:${room}:${effect.table}` });
  }
  if (effect.kind === "allergy" || effect.kind === "swap") buttons.push({ text: "👍 Seen", data: `seen:${room}` });
  return { text: `${ICON[effect.kind]} ${effect.severe ? `<b>${text}</b>` : text}`, buttons };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Leave room for the origin line under Telegram's 4,096-character limit.
function textParts(text: string): string[] {
  const parts: string[] = [];
  while (text.length > 3_800) {
    let end = text.lastIndexOf("\n", 3_800) + 1;
    if (end < 1_900) end = /^[\uDC00-\uDFFF]$/.test(text[3_800]!) ? 3_799 : 3_800;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  return [...parts, text];
}

/** Recognized kitchen commands are actions. Other text goes to the team inbox. */
export function kitchenAction(raw: string, floor: Floor): Action | null {
  const text = normalize(raw.replace(/^\//, ""));
  const up = /^(?:up|ready|pickup|pick up)\s+(?:table\s+|t\s*)?(\d{1,2})$|^(?:table\s+|t\s*)?(\d{1,2})\s+(?:is\s+)?(?:up|ready)$/.exec(text);
  if (up) {
    const table = up[1] ?? up[2]!;
    if (tableById(floor, table)) return { type: "up", table };
  }
  if (/^86\b/.test(text) || /\bout of\b/.test(text)) {
    const dish = findDish(floor, text);
    if (dish) return { type: "out", dish };
  }
  return null;
}

export interface TelegramChat {
  id: number;
  type: string;
  title?: string;
}

interface Sender {
  first_name?: string;
  is_bot?: boolean;
}

export interface TelegramUpdate {
  update_id?: number;
  message?: { chat?: TelegramChat; text?: string; from?: Sender };
  callback_query?: { id?: string; data?: string; message?: { chat?: TelegramChat }; from?: Sender };
}

export class Telegram {
  // Outgoing ids repeat between modes and on restart. Include the mode and a per-process tag.
  private readonly session = randomBytes(6).toString("base64url");

  constructor(
    private readonly token: string | undefined,
    private readonly channels: ReadonlyMap<string, string>,
    private readonly fetcher: Fetch = fetch,
    private readonly log: (line: string) => void = (line) => console.info(line),
  ) {}

  get live(): boolean {
    return Boolean(this.token && this.channels.size);
  }

  channelFor(chat?: TelegramChat): string | undefined {
    if (!chat || (chat.type !== "group" && chat.type !== "supergroup")) return undefined;
    for (const [channel, id] of this.channels) {
      if (id === String(chat.id)) return channel;
    }
    return undefined;
  }

  messageCallback(data: string): { onIt: boolean; mode: Mode; id: string; at: number } | null {
    const [kind, session, mode, id, time, ...rest] = data.split(":");
    if ((kind !== "seen" && kind !== "on") || session !== this.session
      || (mode !== "floor" && mode !== "counter") || !id || !/^m\d+$/.test(id)
      || !time || !/^[0-9a-z]+$/.test(time) || rest.length) return null;
    return { onIt: kind === "on", mode, id, at: Number.parseInt(time, 36) };
  }

  private async call(method: string, body: unknown, timeoutMs: number, cancel?: AbortSignal): Promise<unknown> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await this.fetcher(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: cancel ? AbortSignal.any([timeout, cancel]) : timeout,
    });
    const json = await response.json() as { ok: boolean; result?: unknown };
    if (!response.ok || !json.ok) throw new Error(`Telegram ${method} failed (HTTP ${response.status})`);
    return json.result;
  }

  /** True only when Telegram accepted the send, never in a sample room or dry run. */
  async send(effect: Effect, room: string, team: boolean, floor?: Floor): Promise<boolean> {
    const channel = effect.kind === "message" ? effect.channel : effect.kind === "note" ? "notes" : "kitchen";
    const chat = channel ? this.channels.get(channel) : undefined;
    if (effect.kind === "note" && !chat) return false;
    const original = effect.kind === "message" ? floor?.messages.find((item) => item.id === effect.id) : undefined;
    const ack = original && floor ? `${this.session}:${floor.mode}:${original.id}:${original.at.toString(36)}` : undefined;
    const message = formatEffect(effect, team ? room : "sample", floor, ack);
    if (!team || !this.token || !chat) {
      this.log(`[telegram dry-run:${channel ?? "unknown"}] ${message.text}${message.buttons.length ? ` [${message.buttons.map((b) => b.text).join("] [")}]` : ""}`);
      return false;
    }
    const parts = textParts(effect.text);
    for (const [index, part] of parts.entries()) {
      const last = index === parts.length - 1;
      const output = parts.length === 1 ? message : formatEffect({ ...effect, text: part }, room, floor, last ? ack : undefined);
      await this.call("sendMessage", {
        chat_id: chat,
        text: output.text,
        parse_mode: "HTML",
        disable_notification: index > 0 || (effect.kind !== "message" && !effect.severe && effect.kind !== "ticket"),
        ...(last && output.buttons.length
          ? { reply_markup: { inline_keyboard: [output.buttons.map((button) => ({ text: button.text, callback_data: button.data }))] } }
          : {}),
      }, 5_000);
    }
    return true;
  }

  async answerCallback(id: string, text: string, signal?: AbortSignal): Promise<void> {
    if (!this.live) return;
    await this.call("answerCallbackQuery", { callback_query_id: id, text }, 5_000, signal);
  }

  async getUpdates(timeout: number, offset?: number, signal?: AbortSignal): Promise<TelegramUpdate[]> {
    if (!this.token) throw new Error("Set TELEGRAM_BOT_TOKEN first");
    const result = await this.call("getUpdates", {
      timeout,
      ...(offset === undefined ? {} : { offset }),
      allowed_updates: ["message", "callback_query"],
    }, (timeout + 8) * 1_000, signal);
    if (!Array.isArray(result)) throw new Error("Invalid Telegram updates");
    return result as TelegramUpdate[];
  }

  async poll(handle: (update: TelegramUpdate) => Promise<void>, signal: AbortSignal): Promise<void> {
    let offset: number | undefined;
    let backoff = 1_000;
    while (!signal.aborted) {
      try {
        const updates = await this.getUpdates(25, offset, signal);
        for (const update of updates) {
          if (signal.aborted) return;
          const id = update?.update_id;
          if (typeof id !== "number" || !Number.isSafeInteger(id) || (offset !== undefined && id < offset)) continue;
          await handle(update);
          offset = id + 1;
        }
        backoff = 1_000;
      } catch {
        if (signal.aborted) return;
        this.log(`[telegram] Poll failed; retrying in ${backoff / 1_000}s. Check the token, webhook, and other pollers.`);
        await delay(backoff, undefined, { signal }).catch(() => undefined);
        backoff = Math.min(30_000, backoff * 2);
      }
    }
  }
}
