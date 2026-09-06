import { defineConfig } from "drizzle-kit";

const isProduction =
  process.env.NODE_ENV === "production" || process.env.ENVIRONMENT === "production";

let dbUrl = process.env.DATABASE_URL;
if (isProduction) {
  if (!dbUrl) {
    throw new Error(
      "❌ FATAL: DATABASE_URL environment variable is strictly required for Drizzle in production!"
    );
  }
  if (dbUrl.includes("localhost") || dbUrl.includes("127.0.0.1")) {
    throw new Error("❌ FATAL: DATABASE_URL cannot point to localhost/127.0.0.1 in production!");
  }
} else {
  dbUrl = dbUrl || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";
}

export default defineConfig({
  schema: "../db/src/schema.ts",
  out: "../db/src/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: dbUrl,
  },
});
