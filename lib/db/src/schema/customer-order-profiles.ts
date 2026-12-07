import { createInsertSchema } from "drizzle-zod";
import {
  date,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export interface StoredOrderItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  category?: string;
  categoryName?: string;
  categorySortOrder?: number;
  unitType?: "package" | "bags";
  weight?: string;
  packDescription?: string | null;
}

export const customerOrderProfilesTable = pgTable("customer_order_profiles", {
  customerId: uuid("customer_id").primaryKey(),
  shopName: varchar("shop_name", { length: 80 }).notNull(),
  // Legacy column: delivery areas were removed from the product; kept nullable so old rows survive.
  deliveryArea: text("delivery_area"),
  latestOrder: jsonb("latest_order").$type<StoredOrderItem[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const authenticatedCustomerProfilesTable = pgTable(
  "authenticated_customer_profiles",
  {
    clerkUserId: text("clerk_user_id").primaryKey(),
    customerId: uuid("customer_id").notNull().defaultRandom().unique(),
    shopName: varchar("shop_name", { length: 80 }).notNull(),
    // Legacy column: delivery areas were removed from the product; kept nullable so old rows survive.
    deliveryArea: text("delivery_area"),
    latestOrder: jsonb("latest_order").$type<StoredOrderItem[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export const dailyCustomerOrdersTable = pgTable(
  "daily_customer_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    orderDate: date("order_date", { mode: "string" }).notNull(),
    shopName: varchar("shop_name", { length: 80 }).notNull(),
    // Legacy column: delivery areas were removed from the product; kept nullable so old rows survive.
    deliveryArea: text("delivery_area"),
    items: jsonb("items").$type<StoredOrderItem[]>().notNull(),
    // new | confirmed | delivered | cancelled
    status: text("status").notNull().default("new"),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    customerSubmittedAt: index("daily_customer_orders_user_submitted_at_idx").on(
      table.clerkUserId,
      table.submittedAt,
    ),
  }),
);

export const insertCustomerOrderProfileSchema = createInsertSchema(customerOrderProfilesTable).omit({
  updatedAt: true,
});

export type InsertCustomerOrderProfile = z.infer<typeof insertCustomerOrderProfileSchema>;
export type CustomerOrderProfile = typeof customerOrderProfilesTable.$inferSelect;
