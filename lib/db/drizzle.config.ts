import { defineConfig } from "drizzle-kit";
import { existsSync } from "node:fs";
import path from "path";

// Load local secrets first; shared defaults only fill in values not set locally.
for (const name of [".env.local", ".env"]) {
  const envFile = path.join(__dirname, "../..", name);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

export default defineConfig({
  schema: "./src/schema/*.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
