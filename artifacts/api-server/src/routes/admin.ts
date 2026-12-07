import { Router, type IRouter } from "express";
import { asc, count, desc, eq } from "drizzle-orm";
import {
  CreateAdminSessionBody,
  CreateAdminSessionResponse,
  CreateProductCategoryBody,
  CreateProductCategoryResponse,
  CreateProductBody,
  GetAdminStatusResponse,
  ListAdminCategoriesResponse,
  ListAdminOrdersResponse,
  ListAdminProductsResponse,
  UpdateProductCategoryBody,
  UpdateProductCategoryResponse,
  UpdateOrderStatusBody,
  UpdateProductBody,
} from "@workspace/api-zod";
import {
  dailyCustomerOrdersTable,
  db,
  productCategoriesTable,
  productsTable,
} from "@workspace/db";
import {
  clearAdminSessionCookie,
  getAdminCredentials,
  isAdminSession,
  requireAdmin,
  setAdminSessionCookie,
  verifyAdminCredentials,
} from "../middlewares/requireAdmin";
import { toAdminOrder } from "../lib/admin-orders";
import { toPublicProduct, validateImageData } from "../lib/products";
import {
  listProductCategories,
  productCategoryExists,
  toPublicProductCategory,
} from "../lib/product-categories";

const router: IRouter = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizePackDescription(value: string | null | undefined): string | null {
  const description = value?.trim() ?? "";
  if (!description) return null;
  return description.startsWith("شنتاية") ? description : `شنتاية ${description}`;
}

router.get("/admin/me", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetAdminStatusResponse.parse({ isAdmin: isAdminSession(req) }));
});

router.post("/admin/login", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = CreateAdminSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!getAdminCredentials()) {
    res.status(503).json({ error: "Admin authentication is not configured." });
    return;
  }
  if (!verifyAdminCredentials(parsed.data.pin, parsed.data.password)) {
    res.status(401).json({ error: "Invalid PIN or password." });
    return;
  }
  setAdminSessionCookie(res);
  res.json(CreateAdminSessionResponse.parse({ authenticated: true }));
});

router.post("/admin/logout", (_req, res): void => {
  clearAdminSessionCookie(res);
  res.status(204).end();
});

router.use("/admin", requireAdmin);

/* ------------------------------ categories ------------------------------ */

router.get("/admin/categories", async (_req, res): Promise<void> => {
  res.json(
    ListAdminCategoriesResponse.parse(await listProductCategories()),
  );
});

router.post("/admin/categories", async (req, res): Promise<void> => {
  const parsed = CreateProductCategoryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const name = parsed.data.name.trim();
  if (!name) {
    res.status(400).json({ error: "Category name is required." });
    return;
  }

  const categories = await db
    .select({
      name: productCategoriesTable.name,
      sortOrder: productCategoriesTable.sortOrder,
    })
    .from(productCategoriesTable);
  if (categories.some((category) => category.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    res.status(409).json({ error: "A category with this name already exists." });
    return;
  }
  const maxSortOrder = categories.reduce(
    (max, category) => Math.max(max, category.sortOrder),
    2,
  );
  const [row] = await db
    .insert(productCategoriesTable)
    .values({ name, sortOrder: maxSortOrder + 1 })
    .onConflictDoNothing()
    .returning();
  if (!row) {
    res.status(409).json({ error: "A category with this name already exists." });
    return;
  }
  res.status(201).json(
    CreateProductCategoryResponse.parse(toPublicProductCategory(row)),
  );
});

router.patch("/admin/categories/:categoryId", async (req, res): Promise<void> => {
  const parsed = UpdateProductCategoryBody.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
    res.status(400).json({ error: parsed.success ? "No category changes provided." : parsed.error.message });
    return;
  }
  const categoryId = String(req.params.categoryId);
  const [current] = await db
    .select()
    .from(productCategoriesTable)
    .where(eq(productCategoriesTable.id, categoryId))
    .limit(1);
  if (!current) {
    res.status(404).json({ error: "Category not found." });
    return;
  }
  if (current.isBuiltIn) {
    res.status(409).json({ error: "Built-in categories cannot be changed." });
    return;
  }

  const changes: { name?: string; sortOrder?: number } = {};
  if (parsed.data.name !== undefined) {
    const name = parsed.data.name.trim();
    if (!name) {
      res.status(400).json({ error: "Category name is required." });
      return;
    }
    const categories = await db
      .select({ id: productCategoriesTable.id, name: productCategoriesTable.name })
      .from(productCategoriesTable);
    if (categories.some((category) =>
      category.id !== categoryId
      && category.name.toLocaleLowerCase() === name.toLocaleLowerCase()
    )) {
      res.status(409).json({ error: "A category with this name already exists." });
      return;
    }
    changes.name = name;
  }
  if (parsed.data.sortOrder !== undefined) {
    changes.sortOrder = parsed.data.sortOrder;
  }

  const [row] = await db
    .update(productCategoriesTable)
    .set(changes)
    .where(eq(productCategoriesTable.id, categoryId))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Category not found." });
    return;
  }
  res.json(UpdateProductCategoryResponse.parse(toPublicProductCategory(row)));
});

router.delete("/admin/categories/:categoryId", async (req, res): Promise<void> => {
  const categoryId = String(req.params.categoryId);
  const [category] = await db
    .select()
    .from(productCategoriesTable)
    .where(eq(productCategoriesTable.id, categoryId))
    .limit(1);
  if (!category) {
    res.status(404).json({ error: "Category not found." });
    return;
  }
  if (category.isBuiltIn) {
    res.status(409).json({ error: "Built-in categories cannot be deleted." });
    return;
  }
  const [{ value: productCount }] = await db
    .select({ value: count() })
    .from(productsTable)
    .where(eq(productsTable.category, categoryId));
  if (productCount > 0) {
    res.status(409).json({ error: "Move products out of this category before deleting it." });
    return;
  }
  await db
    .delete(productCategoriesTable)
    .where(eq(productCategoriesTable.id, categoryId));
  res.status(204).end();
});

/* ------------------------------- products ------------------------------- */

router.get("/admin/products", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(productsTable)
    .orderBy(asc(productsTable.sortOrder), asc(productsTable.createdAt));
  res.json(ListAdminProductsResponse.parse(rows.map(toPublicProduct)));
});

router.post("/admin/products", async (req, res): Promise<void> => {
  const parsed = CreateProductBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { imageData, name, description, ingredients, ...rest } = parsed.data;
  if (!await productCategoryExists(rest.category)) {
    res.status(400).json({ error: "Choose an existing product category." });
    return;
  }
  const packDescription = rest.unitType === "bags"
    ? normalizePackDescription(rest.packDescription)
    : null;
  if (packDescription && packDescription.length > 120) {
    res.status(400).json({ error: "Pack description must be 120 characters or fewer." });
    return;
  }
  if (imageData && !validateImageData(imageData)) {
    res.status(400).json({ error: "Invalid or too large image." });
    return;
  }
  const [row] = await db
    .insert(productsTable)
    .values({
      ...rest,
      name: name.trim(),
      description: description.trim(),
      ingredients: ingredients.trim(),
      unitType: rest.unitType ?? "package",
      weight: rest.weight?.trim() ?? "",
      packDescription,
      imageData: imageData ?? null,
    })
    .returning();
  res.status(201).json(toPublicProduct(row));
});

router.put("/admin/products/:productId", async (req, res): Promise<void> => {
  const parsed = UpdateProductBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { imageData, name, description, ingredients, ...rest } = parsed.data;
  if (!await productCategoryExists(rest.category)) {
    res.status(400).json({ error: "Choose an existing product category." });
    return;
  }
  const packDescription = rest.packDescription !== undefined
    ? normalizePackDescription(rest.packDescription)
    : undefined;
  if (rest.unitType === "bags" && packDescription && packDescription.length > 120) {
    res.status(400).json({ error: "Pack description must be 120 characters or fewer." });
    return;
  }
  if (imageData && !validateImageData(imageData)) {
    res.status(400).json({ error: "Invalid or too large image." });
    return;
  }
  const [row] = await db
    .update(productsTable)
    .set({
      ...rest,
      name: name.trim(),
      description: description.trim(),
      ingredients: ingredients.trim(),
      ...(rest.weight !== undefined ? { weight: rest.weight.trim() } : {}),
      ...(rest.unitType === "package"
        ? { packDescription: null }
        : packDescription !== undefined
        ? { packDescription }
          : {}),
      // undefined = keep the current image, null = remove, string = replace
      ...(imageData !== undefined ? { imageData } : {}),
    })
    .where(eq(productsTable.id, String(req.params.productId)))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Product not found." });
    return;
  }
  res.json(toPublicProduct(row));
});

router.delete("/admin/products/:productId", async (req, res): Promise<void> => {
  const deleted = await db
    .delete(productsTable)
    .where(eq(productsTable.id, String(req.params.productId)))
    .returning({ id: productsTable.id });
  if (deleted.length === 0) {
    res.status(404).json({ error: "Product not found." });
    return;
  }
  res.status(204).end();
});

/* -------------------------------- orders -------------------------------- */

router.get("/admin/orders", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(dailyCustomerOrdersTable)
    .orderBy(desc(dailyCustomerOrdersTable.submittedAt))
    .limit(500);
  res.json(ListAdminOrdersResponse.parse(rows.map(toAdminOrder)));
});

router.patch("/admin/orders/:orderId/status", async (req, res): Promise<void> => {
  const parsed = UpdateOrderStatusBody.safeParse(req.body);
  const orderId = String(req.params.orderId);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!UUID_RE.test(orderId)) {
    res.status(404).json({ error: "Order not found." });
    return;
  }
  const [row] = await db
    .update(dailyCustomerOrdersTable)
    .set({ status: parsed.data.status })
    .where(eq(dailyCustomerOrdersTable.id, orderId))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Order not found." });
    return;
  }
  res.json(toAdminOrder(row));
});

export default router;
