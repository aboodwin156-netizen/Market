import { getAuth } from "@clerk/express";
import { Router, type IRouter } from "express";
import type { Request, Response } from "express";
import { desc, eq, inArray, sql } from "drizzle-orm";
import {
  GetCustomerOrderProfileResponse,
  SubmitPreviewCustomerOrderResponse,
  SaveCustomerOrderProfileBody,
  SaveCustomerOrderProfileResponse,
  SubmitCustomerOrderBody,
  SubmitCustomerOrderResponse,
} from "@workspace/api-zod";
import {
  BUILT_IN_PRODUCT_CATEGORIES,
  db,
  authenticatedCustomerProfilesTable,
  dailyCustomerOrdersTable,
  productCategoriesTable,
  productsTable,
  type StoredOrderItem,
} from "@workspace/db";
import { sendOrderToTelegram, TelegramOrderDeliveryError } from "../lib/telegram-orders";

const router: IRouter = Router();
const ORDER_COOLDOWN_MS = 60_000;
const previewOrderCooldowns = new Map<string, number>();

function getLocalPreviewAddress(req: Request): string | null {
  if (
    process.env.NODE_ENV === "production"
    || process.env.TELEGRAM_PREVIEW_ENABLED !== "true"
  ) return null;
  const origin = req.get("origin");
  const address = req.socket.remoteAddress?.replace(/^::ffff:/, "");
  if (!origin || !address || !["127.0.0.1", "::1"].includes(address)) return null;

  try {
    const hostname = new URL(origin).hostname;
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname)
      ? address
      : null;
  } catch {
    return null;
  }
}

function getAuthenticatedUserId(req: Request, res: Response): string | null {
  const userId = getAuth(req).userId;
  if (!userId) {
    res.status(401).json({ error: "Sign-in required." });
    return null;
  }
  return userId;
}

function getDamascusBusinessDate(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Damascus",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => {
    const value = parts.find((entry) => entry.type === type)?.value;
    if (!value) throw new Error(`Missing ${type} in Damascus date.`);
    return value;
  };
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function getCooldownUntil(submittedAt: Date | undefined): Date | null {
  if (!submittedAt) return null;
  const cooldownUntil = new Date(submittedAt.getTime() + ORDER_COOLDOWN_MS);
  return cooldownUntil.getTime() > Date.now() ? cooldownUntil : null;
}

/**
 * Never trust names or prices sent by the browser: rebuild every line from the
 * products table and reject anything that is unknown or switched off.
 */
async function resolveOrderItems(
  items: readonly { productId: string; quantity: number }[],
): Promise<Array<StoredOrderItem & {
  category: string;
  categoryName: string;
  categorySortOrder: number;
}> | null> {
  const quantities = new Map<string, number>();
  for (const item of items) {
    quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  }
  const rows = await db
    .select({
      id: productsTable.id,
      name: productsTable.name,
      price: productsTable.price,
      isActive: productsTable.isActive,
      unitType: productsTable.unitType,
      weight: productsTable.weight,
      packDescription: productsTable.packDescription,
      category: productCategoriesTable.id,
      categoryName: productCategoriesTable.name,
      categorySortOrder: productCategoriesTable.sortOrder,
    })
    .from(productsTable)
    .innerJoin(
      productCategoriesTable,
      eq(productsTable.category, productCategoriesTable.id),
    )
    .where(inArray(productsTable.id, [...quantities.keys()]));
  const resolved: Array<StoredOrderItem & {
    category: string;
    categoryName: string;
    categorySortOrder: number;
  }> = [];
  for (const [productId, quantity] of quantities) {
    const product = rows.find((row) => row.id === productId);
    if (!product || !product.isActive) return null;
    resolved.push({
      productId,
      name: product.name,
      quantity,
      unitPrice: product.price,
      unitType: product.unitType,
      weight: product.weight,
      packDescription: product.packDescription,
      category: product.category,
      categoryName: product.categoryName,
      categorySortOrder: product.categorySortOrder,
    });
  }
  return resolved;
}

router.get("/customer-order", async (req, res): Promise<void> => {
  const userId = getAuthenticatedUserId(req, res);
  if (!userId) return;
  const [[profile], [latestOrder]] = await Promise.all([
    db
      .select()
      .from(authenticatedCustomerProfilesTable)
      .where(eq(authenticatedCustomerProfilesTable.clerkUserId, userId))
      .limit(1),
    db
      .select({ submittedAt: dailyCustomerOrdersTable.submittedAt })
      .from(dailyCustomerOrdersTable)
      .where(eq(dailyCustomerOrdersTable.clerkUserId, userId))
      .orderBy(desc(dailyCustomerOrdersTable.submittedAt))
      .limit(1),
  ]);

  res.json(
    GetCustomerOrderProfileResponse.parse({
      profile: profile ?? null,
      cooldownUntil: getCooldownUntil(latestOrder?.submittedAt)?.toISOString() ?? null,
    }),
  );
});

router.put("/customer-order", async (req, res): Promise<void> => {
  const userId = getAuthenticatedUserId(req, res);
  if (!userId) return;

  const parsed = SaveCustomerOrderProfileBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { shopName, latestOrder } = parsed.data;
  const [profile] = await db
    .insert(authenticatedCustomerProfilesTable)
    .values({
      clerkUserId: userId,
      shopName: shopName.trim(),
      latestOrder,
    })
    .onConflictDoUpdate({
      target: authenticatedCustomerProfilesTable.clerkUserId,
      set: {
        shopName: shopName.trim(),
        latestOrder,
        updatedAt: new Date(),
      },
    })
    .returning();

  res.json(SaveCustomerOrderProfileResponse.parse(profile));
});

router.post("/customer-order/submit", async (req, res): Promise<void> => {
  const userId = getAuthenticatedUserId(req, res);
  if (!userId) return;

  const parsed = SubmitCustomerOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { shopName } = parsed.data;
  const telegramItems = await resolveOrderItems(parsed.data.latestOrder);
  if (!telegramItems) {
    res.status(400).json({ error: "One of the products is no longer available." });
    return;
  }
  const latestOrder: StoredOrderItem[] = telegramItems;
  const submission = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);

    const [lastOrder] = await tx
      .select({ submittedAt: dailyCustomerOrdersTable.submittedAt })
      .from(dailyCustomerOrdersTable)
      .where(eq(dailyCustomerOrdersTable.clerkUserId, userId))
      .orderBy(desc(dailyCustomerOrdersTable.submittedAt))
      .limit(1);
    const cooldownUntil = getCooldownUntil(lastOrder?.submittedAt);
    if (cooldownUntil) return { profile: null, cooldownUntil };

    const [dailyOrder] = await tx
      .insert(dailyCustomerOrdersTable)
      .values({
        clerkUserId: userId,
        orderDate: getDamascusBusinessDate(),
        shopName: shopName.trim(),
        items: latestOrder,
      })
      .returning({ submittedAt: dailyCustomerOrdersTable.submittedAt });

    const [savedProfile] = await tx
      .insert(authenticatedCustomerProfilesTable)
      .values({
        clerkUserId: userId,
        shopName: shopName.trim(),
        latestOrder,
      })
      .onConflictDoUpdate({
        target: authenticatedCustomerProfilesTable.clerkUserId,
        set: {
          shopName: shopName.trim(),
          latestOrder,
          updatedAt: new Date(),
        },
      })
      .returning();

    await sendOrderToTelegram({
      shopName: shopName.trim(),
      items: telegramItems,
    });

    return {
      profile: savedProfile,
      cooldownUntil: new Date(dailyOrder.submittedAt.getTime() + ORDER_COOLDOWN_MS),
    };
  }).catch((error: unknown) => {
    if (error instanceof TelegramOrderDeliveryError) {
      res.status(error.statusCode).json({ error: error.message });
      return null;
    }
    throw error;
  });

  if (!submission) return;
  if (!submission.profile) {
    const retryAfter = Math.max(
      1,
      Math.ceil((submission.cooldownUntil.getTime() - Date.now()) / 1000),
    );
    res.setHeader("Retry-After", String(retryAfter));
    res
      .status(429)
      .json({ error: `Please wait ${retryAfter} seconds before submitting another order.` });
    return;
  }

  res
    .status(201)
    .json(
      SubmitCustomerOrderResponse.parse({
        profile: submission.profile,
        cooldownUntil: submission.cooldownUntil.toISOString(),
      }),
    );
});

router.post("/customer-order/preview-submit", async (req, res): Promise<void> => {
  const address = getLocalPreviewAddress(req);
  if (!address) {
    res.status(404).json({ error: "Not found." });
    return;
  }

  const parsed = SubmitCustomerOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const now = Date.now();
  const cooldownUntil = previewOrderCooldowns.get(address) ?? 0;
  if (cooldownUntil > now) {
    const retryAfter = Math.max(1, Math.ceil((cooldownUntil - now) / 1000));
    res.setHeader("Retry-After", String(retryAfter));
    res.status(429).json({ error: `Please wait ${retryAfter} seconds before submitting another order.` });
    return;
  }

  try {
    await sendOrderToTelegram({
      shopName: parsed.data.shopName.trim(),
      items: parsed.data.latestOrder.map((item) => {
        const category = item.category ?? "extra";
        const builtInCategory = BUILT_IN_PRODUCT_CATEGORIES.find(
          (candidate) => candidate.id === category,
        );
        return {
          ...item,
          category,
          unitType: item.unitType ?? "package",
          weight: item.weight?.trim() ?? "",
          packDescription: item.unitType === "bags"
            ? item.packDescription?.trim() || null
            : null,
          categoryName: item.categoryName?.trim() || builtInCategory?.name || category,
          categorySortOrder: item.categorySortOrder
            ?? builtInCategory?.sortOrder
            ?? BUILT_IN_PRODUCT_CATEGORIES.length,
        };
      }),
    });
  } catch (error) {
    if (error instanceof TelegramOrderDeliveryError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    throw error;
  }

  const nextCooldownUntil = now + ORDER_COOLDOWN_MS;
  previewOrderCooldowns.set(address, nextCooldownUntil);
  res.status(201).json(
    SubmitPreviewCustomerOrderResponse.parse({
      sent: true,
      cooldownUntil: new Date(nextCooldownUntil).toISOString(),
    }),
  );
});

export default router;
