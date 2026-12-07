import { Router, type IRouter } from "express";
import { ListProductCategoriesResponse } from "@workspace/api-zod";
import { listProductCategories } from "../lib/product-categories";

const router: IRouter = Router();

router.get("/categories", async (req, res): Promise<void> => {
  delete req.headers["if-none-match"];
  res.setHeader("Cache-Control", "no-store");
  res.json(ListProductCategoriesResponse.parse(await listProductCategories()));
});

export default router;
