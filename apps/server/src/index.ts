import { createApp } from "./app.js";
import { loadReservations } from "./connectors/calendar.js";
import { ClaudeIntents } from "./connectors/claude.js";
import { loadNotionMenu } from "./connectors/notion.js";
import { Telegram } from "./connectors/telegram.js";
import { readEnv } from "./env.js";
import { Rooms } from "./rooms.js";
import { createWhisper } from "./voice/whisper.js";

const env = readEnv();
const rooms = new Rooms();
const telegram = new Telegram(env.telegramToken, env.telegramChat);
const claude = new ClaudeIntents(env.anthropicKey);
const room = env.room;

const server = createApp({
  rooms,
  telegram,
  claude,
  whisper: createWhisper(env),
  ...(room ? { kitchenRoom: room } : {}),
  ...(env.telegramSecret ? { telegramSecret: env.telegramSecret } : {}),
  trustProxy: env.trustProxy,
  version: "0.1.0",
});

async function syncConnectors() {
  if (!room) return;
  if (env.notionToken && env.notionMenuDb) {
    try {
      const { menu, courses } = await loadNotionMenu(env.notionToken, env.notionMenuDb);
      rooms.setMenu(room, "floor", menu.filter((dish) => dish.section !== "course"));
      if (courses.length) rooms.setMenu(room, "counter", menu.filter((dish) => dish.section === "course"));
      console.info(`[notion] ${menu.length} dishes, ${courses.length} courses`);
    } catch (error) {
      console.warn("[notion]", String(error));
    }
  }
  if (env.googleCalendarId && (env.googleAccessToken || env.googleRefreshToken)) {
    try {
      const bookings = await loadReservations(env.googleCalendarId, {
        ...(env.googleAccessToken ? { accessToken: env.googleAccessToken } : {}),
        ...(env.googleRefreshToken ? { refreshToken: env.googleRefreshToken } : {}),
        ...(env.googleClientId ? { clientId: env.googleClientId } : {}),
        ...(env.googleClientSecret ? { clientSecret: env.googleClientSecret } : {}),
      }, Date.now());
      rooms.setReservations(room, "floor", bookings);
      console.info(`[calendar] ${bookings.length} bookings`);
    } catch (error) {
      console.warn("[calendar]", String(error));
    }
  }
}

server.listen(env.port, env.host, () => {
  console.info(`[omotenashi] http://${env.host}:${env.port} room=${room ?? "-"} telegram=${telegram.live ? "live" : "dry-run"} claude=${claude.enabled ? "on" : "off"}`);
  void syncConnectors();
  setInterval(() => void syncConnectors(), 5 * 60_000).unref();
});
