import assert from "node:assert/strict";
import test from "node:test";
import { getTelegramChatTargetType, sendOrderToTelegram } from "./telegram-orders.ts";

test("classifies a supergroup target without exposing its chat ID", () => {
  assert.equal(getTelegramChatTargetType("-1001234567890"), "supergroup");
  assert.equal(getTelegramChatTargetType("@creamogroup"), "username");
  assert.equal(getTelegramChatTargetType("1234567890"), "numeric");
});

test("sends to the active chat ID from the server environment", async () => {
  const originalFetch = globalThis.fetch;
  const originalBotToken = process.env.TELEGRAM_BOT_TOKEN;
  const originalChatId = process.env.TELEGRAM_CHAT_ID;
  let requestUrl = "";
  let requestBody: { chat_id?: string } = {};

  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  process.env.TELEGRAM_CHAT_ID = "-1001234567890";
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body)) as { chat_id?: string };
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    await sendOrderToTelegram({
      shopName: "Test shop",
      items: [
        {
          name: "Vanilla",
          quantity: 1,
          unitPrice: 1000,
          category: "extra",
          categoryName: "إكسترا",
          categorySortOrder: 2,
        },
      ],
    });
    assert.equal(requestUrl, "https://api.telegram.org/bottest-token/sendMessage");
    assert.equal(requestBody.chat_id, "-1001234567890");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalBotToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = originalBotToken;
    if (originalChatId === undefined) delete process.env.TELEGRAM_CHAT_ID;
    else process.env.TELEGRAM_CHAT_ID = originalChatId;
  }
});
