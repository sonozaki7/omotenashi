// The kitchen's side of the floor, in a Telegram group. The pass and the line already live in group
// chats; this puts the floor there too:
//   floor -> kitchen  every ticket, fire, allergy swap, 86 and course change as one short message, with
//                     buttons ("Up", "Seen") so the kitchen answers with a tap instead of shouting
//   kitchen -> floor  a button press or a short message ("up 4", "86 uni", "salmon 4 min") lands on the
//                     servers' glasses
// Without a bot token it runs dry: the same messages are logged instead of sent.

import type { Action, Effect, Floor } from "../../../../shared/contract.js";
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

/** One message per effect. Severe allergy lines are bold and come with a "Seen" button. */
export function formatEffect(effect: Effect, room: string): OutMessage {
  const text = `${ICON[effect.kind]} ${effect.severe ? `<b>${escapeHtml(effect.text)}</b>` : escapeHtml(effect.text)}`;
  const buttons: OutMessage["buttons"] = [];
  if ((effect.kind === "ticket" || effect.kind === "fire") && effect.table) {
    buttons.push({ text: `✅ Up T${effect.table}`, data: `up:${room}:${effect.table}` });
  }
  if (effect.kind === "allergy" || effect.kind === "swap") buttons.push({ text: "👍 Seen", data: `seen:${room}` });
  return { text, buttons };
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * A kitchen message, turned into a floor action. Short and forgiving: "up 4", "4 up", "table 4 is up",
 * "86 uni", "/86 pie". Anything else is passed to the glasses as a kitchen note (priority 1, fades).
 */
export function kitchenAction(raw: string, floor: Floor): Action | null {
  const text = normalize(raw.replace(/^\//, ""));
  if (!text) return null;
  const up = /^(?:up|ready|pickup|pick up)\s+(?:table\s+|t\s*)?(\d{1,2})$|^(?:table\s+|t\s*)?(\d{1,2})\s+(?:is\s+)?(?:up|ready)$/.exec(text);
  if (up) {
    const table = up[1] ?? up[2]!;
    if (tableById(floor, table)) return { type: "up", table };
  }
  if (/^86\b/.test(text) || /\bout of\b/.test(text)) {
    const dish = findDish(floor, text);
    if (dish) return { type: "out", dish };
  }
  return { type: "kitchen", text: raw.trim().slice(0, 60) };
}

export interface CallbackResult {
  room: string;
  action: Action | null;
  answer: string;
}

/** A button press from the kitchen group. */
export function callbackAction(data: string): CallbackResult | null {
  const [kind, room, table] = data.split(":");
  if (!kind || !room) return null;
  if (kind === "up" && table) return { room, action: { type: "up", table }, answer: `T${table} is up` };
  if (kind === "seen") return { room, action: null, answer: "Seen" };
  return null;
}

export class Telegram {
  constructor(
    private readonly token: string | undefined,
    private readonly chat: string | undefined,
    private readonly fetcher: Fetch = fetch,
    private readonly log: (line: string) => void = (line) => console.info(line),
  ) {}

  get live(): boolean {
    return Boolean(this.token && this.chat);
  }

  private async call(method: string, body: unknown): Promise<unknown> {
    const response = await this.fetcher(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });
    const json = await response.json() as { ok: boolean; description?: string; result?: unknown };
    if (!json.ok) throw new Error(`Telegram ${method}: ${json.description ?? response.status}`);
    return json.result;
  }

  async send(effects: Effect[], room: string): Promise<void> {
    for (const effect of effects) {
      const message = formatEffect(effect, room);
      if (!this.live) {
        this.log(`[telegram dry-run] ${message.text}${message.buttons.length ? ` [${message.buttons.map((b) => b.text).join("] [")}]` : ""}`);
        continue;
      }
      await this.call("sendMessage", {
        chat_id: this.chat,
        text: message.text,
        parse_mode: "HTML",
        disable_notification: !effect.severe && effect.kind !== "ticket",
        ...(message.buttons.length
          ? { reply_markup: { inline_keyboard: [message.buttons.map((button) => ({ text: button.text, callback_data: button.data }))] } }
          : {}),
      });
    }
  }

  async answerCallback(id: string, text: string): Promise<void> {
    if (!this.live) return;
    await this.call("answerCallbackQuery", { callback_query_id: id, text });
  }
}
