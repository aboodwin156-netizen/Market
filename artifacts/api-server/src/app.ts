import express, { type Express } from "express";
import cors from "cors";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";

if (process.env.NODE_ENV === "production") {
  const requiredProductionEnv = [
    "CLERK_SECRET_KEY",
    "CLERK_PUBLISHABLE_KEY",
    "TELEGRAM_BOT_TOKEN",
    "TELEGRAM_CHAT_ID",
  ];
  const missingProductionEnv = requiredProductionEnv.filter(
    (name) => !process.env[name]?.trim(),
  );
  if (!process.env.ADMIN_PIN?.trim() && !process.env.PIN?.trim()) {
    missingProductionEnv.push("ADMIN_PIN (or PIN)");
  }
  if (!process.env.ADMIN_PASSWORD?.trim() && !process.env.PASSWORD?.trim()) {
    missingProductionEnv.push("ADMIN_PASSWORD (or PASSWORD)");
  }
  if ((process.env.ADMIN_SESSION_SECRET?.trim().length ?? 0) < 32) {
    missingProductionEnv.push("ADMIN_SESSION_SECRET (at least 32 characters)");
  }
  if (missingProductionEnv.length > 0) {
    throw new Error(
      `Missing required production environment variables: ${missingProductionEnv.join(", ")}`,
    );
  }
}

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
if (process.env.NODE_ENV !== "production") {
  app.use(cors({ credentials: true, origin: true }));
}
app.use(express.json({ limit: "4mb" }));
app.use(express.urlencoded({ extended: true }));

const clerkAuthMiddleware = clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  }));

app.use((req, res, next) => {
  if (process.env.NODE_ENV !== "production" && !process.env.CLERK_SECRET_KEY) {
    const localPublicGet = req.method === "GET" && (
      req.path === "/api/healthz"
      || req.path === "/api/categories"
      || req.path === "/api/products"
      || /^\/api\/products\/[^/]+\/image$/.test(req.path)
    );
    const localPreviewSubmit = process.env.TELEGRAM_PREVIEW_ENABLED === "true"
      && req.method === "POST"
      && req.path === "/api/customer-order/preview-submit";
    const localAdminApi = req.path.startsWith("/api/admin/");

    if (localPublicGet || localPreviewSubmit || localAdminApi) {
      next();
      return;
    }

    res.status(401).json({ error: "Authentication is unavailable in local preview." });
    return;
  }

  clerkAuthMiddleware(req, res, next);
});

app.use("/api", router);

export default app;
