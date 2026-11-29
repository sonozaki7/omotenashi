// Server configuration, all from environment variables. Every connector is optional: with nothing set
// the server runs private sample floors per device, which is what the glasses and the website use.

export interface Env {
  host: string;
  port: number;
  dataDir: string;
  trustProxy: boolean;
  /** Speech-to-text: whisper.cpp model path (the Docker image bakes one in). */
  whisperModel?: string;
  whisperThreads: number;
  /** Telegram groups keyed by the floor channel id. */
  telegramToken?: string;
  telegramChannels: ReadonlyMap<string, string>;
  telegramPoll: boolean;
  /** Shared secret Telegram echoes in X-Telegram-Bot-Api-Secret-Token on webhook calls. */
  telegramSecret?: string;
  /** Notion database that holds the menu and allergen matrix. */
  notionToken?: string;
  notionMenuDb?: string;
  /** Google Calendar with tonight's bookings. */
  googleCalendarId?: string;
  googleAccessToken?: string;
  googleRefreshToken?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  /** Claude can tighten the shift handover. */
  anthropicKey?: string;
  /** The room the connectors feed (a team shares it by typing this code on their glasses). */
  room?: string;
  /** Explicit fixture used for the dedicated live demo; bookings remain fictional. */
  roomScenario: "legacy" | "harbor-table";
}

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function telegramChannels(source: NodeJS.ProcessEnv): ReadonlyMap<string, string> {
  const channels = new Map<string, string>();
  const configured = optional(source.TELEGRAM_CHANNELS);
  for (const entry of configured?.split(",") ?? []) {
    const match = /^([a-z][a-z0-9_-]{0,31})\s*=\s*(-[1-9]\d*)$/.exec(entry.trim());
    if (!match || channels.has(match[1]!)) throw new Error("Invalid or repeated channel in TELEGRAM_CHANNELS");
    channels.set(match[1]!, match[2]!);
  }
  const kitchen = optional(source.TELEGRAM_CHAT_ID) ?? optional(source.TELEGRAM_KITCHEN_CHAT);
  if (kitchen && !channels.has("kitchen")) {
    if (!/^-[1-9]\d*$/.test(kitchen)) throw new Error("Telegram kitchen chat id must be a negative group id");
    channels.set("kitchen", kitchen);
  }
  if (new Set(channels.values()).size !== channels.size) throw new Error("Each Telegram channel must have a different group id");
  return channels;
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const scenario = optional(source.OMOTENASHI_SCENARIO) ?? "legacy";
  if (scenario !== "legacy" && scenario !== "harbor-table") throw new Error("Invalid OMOTENASHI_SCENARIO");
  return {
    host: source.OMOTENASHI_HOST ?? "127.0.0.1",
    port: Number(source.OMOTENASHI_PORT ?? 8790),
    dataDir: source.OMOTENASHI_DATA_DIR ?? ".data",
    trustProxy: source.OMOTENASHI_TRUST_PROXY === "1",
    whisperModel: optional(source.WHISPER_MODEL),
    whisperThreads: Number(source.WHISPER_THREADS ?? 4),
    telegramToken: optional(source.TELEGRAM_BOT_TOKEN),
    telegramChannels: telegramChannels(source),
    telegramPoll: source.TELEGRAM_POLL === "1",
    telegramSecret: optional(source.TELEGRAM_WEBHOOK_SECRET),
    notionToken: optional(source.NOTION_TOKEN),
    notionMenuDb: optional(source.NOTION_MENU_DB),
    googleCalendarId: optional(source.GOOGLE_CALENDAR_ID),
    googleAccessToken: optional(source.GOOGLE_ACCESS_TOKEN),
    googleRefreshToken: optional(source.GOOGLE_REFRESH_TOKEN),
    googleClientId: optional(source.GOOGLE_CLIENT_ID),
    googleClientSecret: optional(source.GOOGLE_CLIENT_SECRET),
    anthropicKey: optional(source.ANTHROPIC_API_KEY),
    room: optional(source.OMOTENASHI_ROOM)?.toUpperCase(),
    roomScenario: scenario,
  };
}
