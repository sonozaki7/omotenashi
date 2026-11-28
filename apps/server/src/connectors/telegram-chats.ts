import { Telegram, type TelegramChat } from "./telegram.js";

try {
  const telegram = new Telegram(process.env.TELEGRAM_BOT_TOKEN?.trim(), new Map());
  const chats = new Map<number, TelegramChat>();
  // No offset: this lists pending updates without acknowledging them.
  for (const update of await telegram.getUpdates(0)) {
    const chat = update?.message?.chat ?? update?.callback_query?.message?.chat;
    if (chat) chats.set(chat.id, chat);
  }
  if (chats.size) console.table([...chats.values()].map(({ title, type, id }) => ({ title: title ?? "(untitled)", type, id: String(id) })));
  else console.info("No pending chats. Stop any poller, then send a message the bot can see in each group.");
} catch {
  console.error("Could not list chats. Check TELEGRAM_BOT_TOKEN and ensure the webhook and other pollers are off.");
  process.exitCode = 1;
}
