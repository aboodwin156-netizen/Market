import { Router, type IRouter } from "express";
import { asc, eq } from "drizzle-orm";
import { ListProductsResponse } from "@workspace/api-zod";
import { db, productsTable } from "@workspace/db";
import { decodeImageData, toPublicProduct } from "../lib/products";

const router: IRouter = Router();

router.get("/products", async (req, res): Promise<void> => {
  delete req.headers["if-none-match"];
  res.setHeader("Cache-Control", "no-store");
  const rows = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.isActive, true))
    .orderBy(asc(productsTable.sortOrder), asc(productsTable.createdAt));
  res.json(ListProductsResponse.parse(rows.map(toPublicProduct)));
});

router.get("/products/:id/image", async (req, res): Promise<void> => {
  const [row] = await db
    .select({ imageData: productsTable.imageData })
    .from(productsTable)
    .where(eq(productsTable.id, String(req.params.id)))
    .limit(1);
  const decoded = row?.imageData ? decodeImageData(row.imageData) : null;
  if (!decoded) {
    res.status(404).end();
    return;
  }
  res.setHeader("Content-Type", decoded.type);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.send(decoded.buffer);
});

export default router;
