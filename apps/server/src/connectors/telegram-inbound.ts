import type { Mode } from "../../../../shared/contract.js";
import { tableById } from "../../../../shared/engine.js";
import type { Rooms } from "../rooms.js";
import { kitchenAction, type Telegram, type TelegramUpdate } from "./telegram.js";

const TEAM_TEXT_MAX = 280;
const MODES: Mode[] = ["floor", "counter"];

export function cleanText(raw: unknown, max = TEAM_TEXT_MAX): string {
  return typeof raw === "string" ? Array.from(raw.trim()).slice(0, max).join("") : "";
}

/** Shared by the webhook and poller. Only groups mapped to the configured team room can write. */
export function telegramReceiver(telegram: Telegram, rooms: Rooms, room: string | undefined, signal: AbortSignal) {
  const recent = new Set<number>();
  return async (update: TelegramUpdate): Promise<void> => {
    if (!room || !update || typeof update !== "object") return;
    // Telegram may retry a webhook even after the floor has applied it.
    if (typeof update.update_id === "number" && Number.isSafeInteger(update.update_id)) {
      if (recent.has(update.update_id)) return;
      recent.add(update.update_id);
      if (recent.size > 2_000) recent.delete(recent.values().next().value!);
    }

    const callback = update.callback_query;
    if (callback) {
      const channel = telegram.channelFor(callback.message?.chat);
      if (!channel || typeof callback.id !== "string" || typeof callback.data !== "string") return;
      const pressed = telegram.messageCallback(callback.data);
      const from = cleanText(callback.from?.first_name, 64);
      let answer = "No longer active";
      if (pressed) {
        const { floor } = rooms.floor(room, pressed.mode, true);
        const original = floor.messages.find((item) => item.id === pressed.id && item.dir === "out"
          && item.at === pressed.at && item.channel === channel);
        if (original) {
          rooms.updateDelivery(room, pressed.mode, original, "seen");
          if (pressed.onIt) {
            rooms.act(room, pressed.mode, {
              type: "inbox", channel, text: "On it",
              ...(from ? { from } : {}),
              ...(original.table ? { table: original.table } : {}),
              ...(original.seat !== undefined ? { seat: original.seat } : {}),
            }, true);
          }
          answer = pressed.onIt ? "On it" : "Seen";
        }
      } else if (channel === "kitchen") {
        // Keep the existing kitchen buttons working.
        const [kind, key, table, ...rest] = callback.data.split(":");
        if (!rest.length && key === room) {
          if (kind === "seen" && !table) answer = "Seen";
          if (kind === "up" && table) {
            const mode = MODES.find((mode) => tableById(rooms.floor(room, mode, true).floor, table));
            if (mode) {
              rooms.act(room, mode, { type: "up", table }, true);
              answer = `T${table} is up`;
            }
          }
        }
      }
      await telegram.answerCallback(callback.id, answer, signal).catch(() => {
        if (!signal.aborted) console.warn("[telegram] Could not acknowledge a button");
      });
      return;
    }

    const message = update.message;
    const channel = telegram.channelFor(message?.chat);
    const text = cleanText(message?.text);
    if (!channel || !text || message?.from?.is_bot) return;
    const from = cleanText(message?.from?.first_name, 64);
    const floors = MODES.map((mode) => rooms.floor(room, mode, true).floor);
    if (channel === "kitchen") {
      let handled = false;
      for (const floor of floors) {
        const action = kitchenAction(text, floor);
        if (action) {
          rooms.act(room, floor.mode, action, true);
          handled = true;
        }
      }
      if (handled) return; // Do not turn the command into an inbox line or echo it back to Telegram.
    }
    for (const floor of floors) {
      if (floor.channels.some((item) => item.id === channel)) {
        rooms.act(room, floor.mode, { type: "inbox", channel, text, ...(from ? { from } : {}) }, true);
      }
    }
  };
}
