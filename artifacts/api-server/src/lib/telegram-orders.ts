import { logger } from "./logger.ts";
import {
  formatTelegramOrder,
  type TelegramOrderMessageInput,
} from "./telegram-order-message.ts";

const TELEGRAM_MESSAGE_LIMIT = 4096;
const TELEGRAM_REQUEST_TIMEOUT_MS = 10_000;

export function getTelegramChatTargetType(
  chatId: string | undefined,
): "unset" | "supergroup" | "group" | "username" | "numeric" | "other" {
  const target = chatId?.trim();
  if (!target) return "unset";
  if (/^-100\d+$/.test(target)) return "supergroup";
  if (/^-\d+$/.test(target)) return "group";
  if (/^@[A-Za-z0-9_]+$/.test(target)) return "username";
  if (/^\d+$/.test(target)) return "numeric";
  return "other";
}

export class TelegramOrderDeliveryError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "TelegramOrderDeliveryError";
    this.statusCode = statusCode;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isTelegramSuccess(
  value: unknown,
): value is Record<string, unknown> & { ok: true } {
  return isRecord(value) && "ok" in value && value.ok === true;
}

function getNetworkErrorCode(error: unknown): string | undefined {
  if (!isRecord(error) || !isRecord(error.cause) || !("code" in error.cause)) {
    return undefined;
  }
  const code = error.cause.code;
  return typeof code === "string" && /^[A-Z0-9_]{1,48}$/.test(code)
    ? code
    : undefined;
}

function getTelegramErrorDetails(
  result: unknown,
  botToken: string,
  chatId: string,
): { telegramErrorCode?: number; telegramDescription?: string } {
  if (!isRecord(result)) return {};

  const details: {
    telegramErrorCode?: number;
    telegramDescription?: string;
  } = {};
  if (typeof result.error_code === "number") {
    details.telegramErrorCode = result.error_code;
  }
  if (typeof result.description === "string") {
    details.telegramDescription = result.description
      .split(botToken).join("[redacted]")
      .split(chatId).join("[redacted]")
      .replace(/\s+/g, " ")
      .slice(0, 200);
  }
  return details;
}

export async function sendOrderToTelegram(order: TelegramOrderMessageInput): Promise<void> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!botToken || !chatId) {
    logger.error(
      {
        botTokenConfigured: Boolean(botToken),
        chatIdConfigured: Boolean(chatId),
        chatTargetType: getTelegramChatTargetType(chatId),
      },
      "Telegram order delivery is not configured",
    );
    throw new TelegramOrderDeliveryError(
      "Telegram order delivery is not configured.",
      503,
    );
  }

  const text = formatTelegramOrder(
    order,
    process.env.TELEGRAM_DIVIDER_LINES?.trim().toLowerCase() === "true",
  );
  if (text.length > TELEGRAM_MESSAGE_LIMIT) {
    logger.warn(
      { messageLength: text.length, messageLimit: TELEGRAM_MESSAGE_LIMIT },
      "Telegram order message exceeds the message limit",
    );
    throw new TelegramOrderDeliveryError(
      "Order details exceed Telegram's message limit.",
      413,
    );
  }

  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" }),
      signal: AbortSignal.timeout(TELEGRAM_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    logger.warn(
      {
        chatTargetType: getTelegramChatTargetType(chatId),
        errorType: error instanceof Error ? error.name : "unknown",
        networkErrorCode: getNetworkErrorCode(error),
      },
      "Telegram order delivery request failed",
    );
    throw new TelegramOrderDeliveryError("Telegram delivery failed.", 502);
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch (error) {
    logger.warn(
      {
        chatTargetType: getTelegramChatTargetType(chatId),
        httpStatus: response.status,
        errorType: error instanceof Error ? error.name : "unknown",
      },
      "Telegram returned an unreadable order response",
    );
    throw new TelegramOrderDeliveryError("Telegram delivery failed.", 502);
  }

  if (!response.ok || !isTelegramSuccess(result)) {
    logger.warn(
      {
        chatTargetType: getTelegramChatTargetType(chatId),
        httpStatus: response.status,
        ...getTelegramErrorDetails(result, botToken, chatId),
      },
      "Telegram rejected an order",
    );
    throw new TelegramOrderDeliveryError("Telegram delivery failed.", 502);
  }
}
