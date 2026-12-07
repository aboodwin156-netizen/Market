import type { dailyCustomerOrdersTable } from "@workspace/db";

type AdminOrderSource = Pick<
  typeof dailyCustomerOrdersTable.$inferSelect,
  "id" | "shopName" | "submittedAt" | "orderDate" | "status" | "items"
>;

export function toAdminOrder(row: AdminOrderSource) {
  return {
    id: row.id,
    shopName: row.shopName,
    submittedAt: row.submittedAt,
    orderDate: row.orderDate,
    status: row.status,
    items: row.items,
    totalItems: row.items.reduce((sum, item) => sum + item.quantity, 0),
    totalPrice: row.items.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice,
      0,
    ),
  };
}
