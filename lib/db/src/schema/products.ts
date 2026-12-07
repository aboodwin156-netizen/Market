import { sql } from "drizzle-orm";
import {
  boolean,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const BUILT_IN_PRODUCT_CATEGORIES = [
  { id: "premium", name: "الممتاز", sortOrder: 0 },
  { id: "top", name: "توب", sortOrder: 1 },
  { id: "extra", name: "إكسترا", sortOrder: 2 },
] as const;
export type ProductCategory = string;
export const PRODUCT_UNIT_TYPES = ["package", "bags"] as const;
export type ProductUnitType = (typeof PRODUCT_UNIT_TYPES)[number];

export const productCategoriesTable = pgTable(
  "product_categories",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    name: varchar("name", { length: 80 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isBuiltIn: boolean("is_built_in").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    nameUnique: uniqueIndex("product_categories_name_unique_idx").on(
      sql`lower(${table.name})`,
    ),
  }),
);

export const productsTable = pgTable("products", {
  // Text IDs preserve compatibility with product IDs in saved order snapshots.
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  ingredients: text("ingredients").notNull().default(""),
  category: text("category")
    .$type<ProductCategory>()
    .notNull()
    .default("extra")
    .references(() => productCategoriesTable.id, { onDelete: "restrict" }),
  unitType: text("unit_type").$type<ProductUnitType>().notNull().default("package"),
  weight: varchar("weight", { length: 80 }).notNull().default(""),
  packDescription: varchar("pack_description", { length: 120 }),
  price: integer("price").notNull(),
  // Image kept as a data URL; served through GET /api/products/:id/image
  imageData: text("image_data"),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type ProductRow = typeof productsTable.$inferSelect;
