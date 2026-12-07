import assert from "node:assert/strict";
import test from "node:test";
import { toAdminOrder } from "./admin-orders.ts";

test("admin order summary preserves category snapshots and calculates totals", () => {
  const submittedAt = new Date("2026-12-07T10:00:00.000Z");
  const result = toAdminOrder({
    id: "order-1",
    shopName: "متجر الشام",
    submittedAt,
    orderDate: "2026-12-07",
    status: "new",
    items: [
      {
        productId: "vanilla",
        name: "فانيلا",
        quantity: 2,
        unitPrice: 4500,
        category: "premium",
        categoryName: "الممتاز",
        categorySortOrder: 0,
      },
      {
        productId: "custom-product",
        name: "خلطة خاصة",
        quantity: 3,
        unitPrice: 7000,
        category: "custom-category",
        categoryName: "خلطات خاصة",
        categorySortOrder: 3,
        unitType: "bags",
        weight: "500 غرام",
        packDescription: "شنتاية 25 كيس",
      },
    ],
  });

  assert.equal(result.shopName, "متجر الشام");
  assert.equal(result.submittedAt, submittedAt);
  assert.equal(result.totalItems, 5);
  assert.equal(result.totalPrice, 30_000);
  assert.deepEqual(result.items.map((item) => item.categoryName), [
    "الممتاز",
    "خلطات خاصة",
  ]);
  assert.deepEqual(
    [result.items[1].unitType, result.items[1].weight, result.items[1].packDescription],
    ["bags", "500 غرام", "شنتاية 25 كيس"],
  );
});

test("admin order summary supports historical items without category snapshots", () => {
  const result = toAdminOrder({
    id: "order-old",
    shopName: "متجر قديم",
    submittedAt: new Date("2026-01-01T10:00:00.000Z"),
    orderDate: "2026-01-01",
    status: "new",
    items: [
      { productId: "vanilla", name: "فانيلا", quantity: 1, unitPrice: 3000 },
    ],
  });

  assert.equal(result.totalItems, 1);
  assert.equal(result.totalPrice, 3000);
  assert.equal("categoryName" in result.items[0], false);
});
