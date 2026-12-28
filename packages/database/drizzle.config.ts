import dbConfig from "../db/drizzle.config";

// Legacy entry point for invocations from packages/database. Drizzle Kit
// resolves these paths from the working directory.
export default {
  ...dbConfig,
  schema: "../db/src/schema.ts",
  out: "../db/src/migrations",
};
