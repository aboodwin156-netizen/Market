import assert from "node:assert/strict";
import test from "node:test";
import { formatTelegramOrder, type TelegramOrderMessageInput } from "./telegram-order-message.ts";

const order: TelegramOrderMessageInput = {
  shopName: "متجر الشام",
  items: [
    { name: "فانيلا", quantity: 2, unitPrice: 4_500, category: "premium", categoryName: "الممتاز", categorySortOrder: 0 },
    { name: "شوكولا", quantity: 1, unitPrice: 5_000, category: "premium", categoryName: "الممتاز", categorySortOrder: 0 },
    { name: "فستق", quantity: 3, unitPrice: 6_000, category: "top", categoryName: "توب", categorySortOrder: 1 },
  ],
};

test("formats ordered products in category groups with two lines per item", () => {
  assert.equal(
    formatTelegramOrder(order),
    [
      "اسم المحل: متجر الشام",
      "",
      "الممتاز",
      "1. فانيلا (عبوة)",
      "الكمية: 2 | سعر الوحدة: 4,500 ل.س | الإجمالي: 9,000 ل.س",
      "2. شوكولا (عبوة)",
      "الكمية: 1 | سعر الوحدة: 5,000 ل.س | الإجمالي: 5,000 ل.س",
      "",
      "توب",
      "1. فستق (عبوة)",
      "الكمية: 3 | سعر الوحدة: 6,000 ل.س | الإجمالي: 18,000 ل.س",
      "",
      "إجمالي الوحدات: 6",
      "الإجمالي الكلي: 32,000 ل.س",
    ].join("\n"),
  );
});

test("omits empty categories and can insert optional section dividers", () => {
  const message = formatTelegramOrder(order, true);
  assert.equal(message.includes("إكسترا"), false);
  assert.equal(message.split("──────────").length, 4);
  assert.match(message, /^اسم المحل: متجر الشام\n──────────\nالممتاز/);
  assert.match(message, /──────────\nتوب/);
  assert.match(message, /──────────\nإجمالي الوحدات/);
});

test("escapes Telegram HTML fields and includes no additional customer details", () => {
  const message = formatTelegramOrder({
    shopName: "A & <B>",
    items: [{ name: "Cream <One>", quantity: 1, unitPrice: 1_000, category: "extra", categoryName: "إكسترا", categorySortOrder: 2 }],
  });
  assert.match(message, /اسم المحل: A &amp; &lt;B&gt;/);
  assert.match(message, /1\. Cream &lt;One&gt; \(عبوة\)/);
  assert.doesNotMatch(message, /phone|هاتف|منطقة|الوقت/);
});

test("groups custom categories by their stored order and hides empty categories", () => {
  const message = formatTelegramOrder({
    shopName: "متجر الشام",
    items: [
      { name: "خلطة خاصة", quantity: 1, unitPrice: 7_000, category: "custom-1", categoryName: "نكهات خاصة", categorySortOrder: 3 },
      { name: "فانيلا", quantity: 2, unitPrice: 4_500, category: "premium", categoryName: "الممتاز", categorySortOrder: 0 },
      { name: "خلطة أخرى", quantity: 3, unitPrice: 8_000, category: "custom-1", categoryName: "نكهات خاصة", categorySortOrder: 3 },
    ],
  });
  assert.ok(message.indexOf("الممتاز") < message.indexOf("نكهات خاصة"));
  assert.match(message, /نكهات خاصة\n1\. خلطة خاصة \(عبوة\)\nالكمية:/);
  assert.match(message, /2\. خلطة أخرى \(عبوة\)\nالكمية:/);
  assert.doesNotMatch(message, /توب|إكسترا/);
});

test("includes bag type, weight, and bundle on the first line of each two-line item", () => {
  const message = formatTelegramOrder({
    shopName: "متجر الشام",
    items: [{
      name: "فستق",
      quantity: 2,
      unitPrice: 3_000,
      category: "extra",
      categoryName: "إكسترا",
      categorySortOrder: 2,
      unitType: "bags",
      weight: "500 غرام",
      packDescription: "شنتاية 25 كيس",
    }],
  });
  assert.match(message, /^اسم المحل: متجر الشام\n\nإكسترا\n1\. فستق \(شنتاية 25 كيس · 500 غرام\)\nالكمية: 2/);
  assert.equal(message.split("\n").filter((line) => line.startsWith("1. ")).length, 1);
});

test("formats a standard bag as one bag and keeps the shop name as the only customer detail", () => {
  const message = formatTelegramOrder({
    shopName: "متجر الشام",
    items: [{
      name: "فستق",
      quantity: 1,
      unitPrice: 3_000,
      category: "extra",
      categoryName: "إكسترا",
      categorySortOrder: 2,
      unitType: "bags",
      weight: "400 غرام",
    }],
  });
  assert.match(message, /^اسم المحل: متجر الشام\n\nإكسترا\n1\. فستق \(كيس · 400 غرام\)/);
  assert.doesNotMatch(message, /هاتف|رقم الهاتف|طلبية جديدة/);
});
