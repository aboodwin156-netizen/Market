import { Router, type IRouter } from "express";
import healthRouter from "./health";
import customerOrderRouter from "./customer-order";
import categoriesRouter from "./categories";
import productsRouter from "./products";
import adminRouter from "./admin";

const router: IRouter = Router();

router.use(healthRouter);
router.use(categoriesRouter);
router.use(customerOrderRouter);
router.use(productsRouter);
router.use(adminRouter);

export default router;
