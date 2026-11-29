import { createApp } from "./app.js";
import { join } from "node:path";
import { loadReservations } from "./connectors/calendar.js";
import { ClaudeHandover } from "./connectors/claude.js";
import { loadNotionMenu } from "./connectors/notion.js";
import { Telegram } from "./connectors/telegram.js";
import { readEnv } from "./env.js";
import { Rooms } from "./rooms.js";
import { createProductRuntime } from "./product/runtime.js";
import { createWhisper } from "./voice/whisper.js";

const env = readEnv();
// "notes" is where note effects are posted, not a team chat the glasses message.
const rooms = new Rooms(Date.now, [...env.telegramChannels.keys()].filter((id) => id !== "notes"), env.roomScenario, join(env.dataDir, "rooms.sqlite"));
const telegram = new Telegram(env.telegramToken, env.telegramChannels);
const claude = new ClaudeHandover(env.anthropicKey);
const room = env.room;
const product = createProductRuntime(env.dataDir, "omotenashi", "0.4.0");

const server = createApp({
  rooms,
  telegram,
  claude,
  whisper: createWhisper(env),
  ...(room ? { teamRoom: room } : {}),
  ...(env.telegramSecret ? { telegramSecret: env.telegramSecret } : {}),
  telegramPoll: env.telegramPoll,
  trustProxy: env.trustProxy,
  product,
  version: "0.4.0",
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
  console.info(`[omotenashi] http://${env.host}:${env.port} team=${room ? "configured" : "off"} telegram=${room && telegram.live ? "live" : "dry-run"} claude=${claude.enabled ? "on" : "off"}`);
  void syncConnectors();
  setInterval(() => void syncConnectors(), 5 * 60_000).unref();
});

const shutdown = () => {
  server.close();
  rooms.close();
  product.close();
};
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
