import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const ADMIN_SESSION_COOKIE = "mr_creamo_admin";
export const ADMIN_SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;

interface AdminCredentials {
  pin: string;
  password: string;
  signingSecret: string;
}

function firstConfigured(primary: string, fallback: string): string {
  return process.env[primary]?.trim() || process.env[fallback]?.trim() || "";
}

export function getAdminCredentials(): AdminCredentials | null {
  const isProduction = process.env.NODE_ENV === "production";
  const pin = firstConfigured("ADMIN_PIN", "PIN")
    || (!isProduction ? process.env.PREVIEW_ADMIN_PIN?.trim() ?? "" : "");
  const password = firstConfigured("ADMIN_PASSWORD", "PASSWORD")
    || (!isProduction ? process.env.PREVIEW_ADMIN_PASSWORD?.trim() ?? "" : "");
  const signingSecret = process.env.ADMIN_SESSION_SECRET?.trim()
    || (!isProduction && pin && password
      ? createHash("sha256").update(`local-admin-session\0${pin}\0${password}`).digest("base64url")
      : "");
  if (!pin || !password || !signingSecret) return null;
  return { pin, password, signingSecret };
}

function safeEqual(actual: string, expected: string): boolean {
  const actualHash = createHash("sha256").update(actual).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}

export function verifyAdminCredentials(pin: string, password: string): boolean {
  const configured = getAdminCredentials();
  if (!configured) return false;
  return safeEqual(pin, configured.pin) && safeEqual(password, configured.password);
}

function getCookie(req: Request, name: string): string | null {
  const cookie = req.headers.cookie?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!cookie) return null;
  try {
    return decodeURIComponent(cookie.slice(name.length + 1));
  } catch {
    return null;
  }
}

function signExpiry(expiresAt: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`${ADMIN_SESSION_COOKIE}.${expiresAt}`)
    .digest("base64url");
}

export function isAdminSession(req: Request): boolean {
  const configured = getAdminCredentials();
  const token = getCookie(req, ADMIN_SESSION_COOKIE);
  if (!configured || !token) return false;

  const [expiresAt, signature, ...rest] = token.split(".");
  if (!expiresAt || !signature || rest.length > 0) return false;
  const expiry = Number(expiresAt);
  if (!Number.isSafeInteger(expiry) || expiry <= Date.now()) return false;
  return safeEqual(signature, signExpiry(expiresAt, configured.signingSecret));
}

export function setAdminSessionCookie(res: Response): void {
  const configured = getAdminCredentials();
  if (!configured) throw new Error("Admin authentication is not configured.");
  const expiresAt = String(Date.now() + ADMIN_SESSION_MAX_AGE_MS);
  const token = `${expiresAt}.${signExpiry(expiresAt, configured.signingSecret)}`;
  res.cookie(ADMIN_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/admin",
    maxAge: ADMIN_SESSION_MAX_AGE_MS,
  });
}

export function clearAdminSessionCookie(res: Response): void {
  res.clearCookie(ADMIN_SESSION_COOKIE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/admin",
  });
}

export function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader("Cache-Control", "no-store");
  if (!isAdminSession(req)) {
    res.status(401).json({ error: "Admin authentication required." });
    return;
  }
  next();
}
