import { asc, eq } from "drizzle-orm";
import {
  BUILT_IN_PRODUCT_CATEGORIES,
  db,
  productCategoriesTable,
  type ProductCategory,
} from "@workspace/db";

type ProductCategoryRow = typeof productCategoriesTable.$inferSelect;

export function toPublicProductCategory(row: ProductCategoryRow) {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sortOrder,
    isBuiltIn: row.isBuiltIn,
  };
}

export async function listProductCategories() {
  const rows = await db
    .select()
    .from(productCategoriesTable)
    .orderBy(asc(productCategoriesTable.sortOrder), asc(productCategoriesTable.createdAt));
  return rows.map(toPublicProductCategory);
}

export async function productCategoryExists(id: ProductCategory): Promise<boolean> {
  const [row] = await db
    .select({ id: productCategoriesTable.id })
    .from(productCategoriesTable)
    .where(eq(productCategoriesTable.id, id))
    .limit(1);
  return row !== undefined;
}

export async function seedProductCategoriesIfMissing(): Promise<void> {
  await db
    .insert(productCategoriesTable)
    .values(
      BUILT_IN_PRODUCT_CATEGORIES.map((category) => ({
        ...category,
        isBuiltIn: true,
      })),
    )
    .onConflictDoNothing();
}
