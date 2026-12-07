import app from "./app";
import { logger } from "./lib/logger";
import { seedProductCategoriesIfMissing } from "./lib/product-categories";
import { getTelegramChatTargetType } from "./lib/telegram-orders";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error("PORT must be set by the runtime or local environment.");
}
const port = Number(rawPort);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const telegramChatId = process.env.TELEGRAM_CHAT_ID?.trim();
logger.info(
  {
    chatIdConfigured: Boolean(telegramChatId),
    chatTargetType: getTelegramChatTargetType(telegramChatId),
  },
  "Telegram order destination loaded",
);

await seedProductCategoriesIfMissing();

const server = app.listen(port, () => {
  logger.info({ port }, "Server listening");
});
server.on("error", (err) => {
  logger.error({ err, port }, "Error listening on port");
  process.exit(1);
});
