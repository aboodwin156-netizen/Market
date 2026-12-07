import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import {
  getAdminCredentials,
  isAdminSession,
  requireAdmin,
  setAdminSessionCookie,
  verifyAdminCredentials,
} from "./requireAdmin.ts";

const ENV_KEYS = [
  "ADMIN_PIN",
  "PIN",
  "ADMIN_PASSWORD",
  "PASSWORD",
  "ADMIN_SESSION_SECRET",
  "PREVIEW_ADMIN_PIN",
  "PREVIEW_ADMIN_PASSWORD",
  "NODE_ENV",
] as const;

function withAdminEnv(run: () => void): void {
  const previous = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.ADMIN_PIN = "5729";
  process.env.ADMIN_PASSWORD = "correct horse battery";
  process.env.ADMIN_SESSION_SECRET = "a".repeat(48);
  process.env.NODE_ENV = "development";
  try {
    run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("validates server credentials with the supported environment aliases", () => {
  withAdminEnv(() => {
    assert.equal(verifyAdminCredentials("5729", "correct horse battery"), true);
    assert.equal(verifyAdminCredentials("5728", "correct horse battery"), false);
    assert.equal(verifyAdminCredentials("5729", "wrong"), false);

    delete process.env.ADMIN_PIN;
    delete process.env.ADMIN_PASSWORD;
    process.env.PIN = "2468";
    process.env.PASSWORD = "legacy password";
    assert.equal(verifyAdminCredentials("2468", "legacy password"), true);

    process.env.ADMIN_PIN = "9999";
    assert.equal(verifyAdminCredentials("2468", "legacy password"), false);
  });
});

test("supports prior local-only credentials only through the Express server", () => {
  withAdminEnv(() => {
    delete process.env.ADMIN_PIN;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_SESSION_SECRET;
    process.env.PREVIEW_ADMIN_PIN = "1357";
    process.env.PREVIEW_ADMIN_PASSWORD = "local-only password";

    assert.equal(verifyAdminCredentials("1357", "local-only password"), true);
    process.env.NODE_ENV = "production";
    assert.equal(getAdminCredentials(), null);
    assert.equal(verifyAdminCredentials("1357", "local-only password"), false);
  });
});

test("issues an HttpOnly signed session cookie and rejects tampering", () => {
  withAdminEnv(() => {
    let cookie: { name: string; value: string; httpOnly?: boolean; secure?: boolean; sameSite?: string; path?: string } | undefined;
    const response = {
      cookie(name: string, value: string, options: { httpOnly?: boolean; secure?: boolean; sameSite?: boolean | "lax" | "strict" | "none"; path?: string }) {
        cookie = { name, value, ...options, sameSite: String(options.sameSite) };
      },
    } as unknown as Response;

    setAdminSessionCookie(response);
    assert.ok(cookie);
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.secure, false);
    assert.equal(cookie.sameSite, "strict");
    assert.equal(cookie.path, "/api/admin");

    const request = (value: string) => ({
      headers: { cookie: `${cookie?.name}=${value}` },
    }) as unknown as Request;
    assert.equal(isAdminSession(request(cookie.value)), true);
    assert.equal(isAdminSession(request(`${cookie.value.slice(0, -1)}x`)), false);
    assert.equal(isAdminSession(request("1.invalid")), false);
  });
});

test("marks the admin session cookie Secure in production", () => {
  withAdminEnv(() => {
    process.env.NODE_ENV = "production";
    let secure = false;
    const response = {
      cookie(_name: string, _value: string, options: { secure?: boolean }) {
        secure = options.secure === true;
      },
    } as unknown as Response;

    setAdminSessionCookie(response);
    assert.equal(secure, true);
  });
});

test("returns 401 for protected requests without a valid admin session", () => {
  withAdminEnv(() => {
    let statusCode = 0;
    let calledNext = false;
    const response = {
      setHeader() {},
      status(code: number) {
        statusCode = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Response;
    const request = { headers: {} } as unknown as Request;

    requireAdmin(request, response, () => { calledNext = true; });
    assert.equal(statusCode, 401);
    assert.equal(calledNext, false);
  });
});

test("does not authenticate if any required server secret is missing", () => {
  withAdminEnv(() => {
    process.env.NODE_ENV = "production";
    delete process.env.ADMIN_SESSION_SECRET;
    assert.equal(getAdminCredentials(), null);
    assert.equal(verifyAdminCredentials("5729", "correct horse battery"), false);
  });
});
