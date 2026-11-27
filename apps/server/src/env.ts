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
  /** Telegram kitchen channel. */
  telegramToken?: string;
  telegramChat?: string;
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
  /** Claude places phrases the deterministic rules cannot. */
  anthropicKey?: string;
  /** The room the connectors feed (a team shares it by typing this code on their glasses). */
  room?: string;
}

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return {
    host: source.OMOTENASHI_HOST ?? "127.0.0.1",
    port: Number(source.OMOTENASHI_PORT ?? 8790),
    dataDir: source.OMOTENASHI_DATA_DIR ?? ".data",
    trustProxy: source.OMOTENASHI_TRUST_PROXY === "1",
    whisperModel: optional(source.WHISPER_MODEL),
    whisperThreads: Number(source.WHISPER_THREADS ?? 4),
    telegramToken: optional(source.TELEGRAM_BOT_TOKEN),
    telegramChat: optional(source.TELEGRAM_KITCHEN_CHAT),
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
  };
}
