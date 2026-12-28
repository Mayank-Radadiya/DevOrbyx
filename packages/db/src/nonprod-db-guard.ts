const databaseUrlKeys = [
  "DATABASE_URL",
  "DATABASE_READ_URL",
  "DATABASE_POOLED_URL",
  "POSTGRES_URL",
  "POSTGRES_URL_NON_POOLING",
  "DATABASE_URL_UNPOOLED",
] as const;

const hostPattern = /^[a-z0-9.-]+(?::[0-9]+)?$/i;
const routingParameters = new Set([
  "host",
  "hostname",
  "hostaddr",
  "port",
  "options",
  "service",
  "servicefile",
  "socket",
  "path",
  "database",
  "dbname",
]);

function parseDatabaseUrl(key: string, value: string | undefined): URL {
  if (!value?.trim()) {
    throw new Error(`${key} is required for non-production Vercel database isolation.`);
  }

  let url: URL;
  try {
    url = new URL(value);
    // Postgres.js decodes credentials separately, and URL accepts invalid percent escapes.
    decodeURI(value);
  } catch {
    throw new Error(`${key} must be a valid PostgreSQL URL.`);
  }

  if (
    !/^postgres(?:ql)?:\/\//.test(value) ||
    !hostPattern.test(url.host) ||
    /[\s\\#]/.test(value) ||
    url.port === "0"
  ) {
    throw new Error(`${key} must be a PostgreSQL URL with one TCP host.`);
  }
  for (const parameter of url.searchParams.keys()) {
    if (routingParameters.has(parameter.toLowerCase())) {
      throw new Error(`${key} must not contain connection routing parameters.`);
    }
  }
  return url;
}

/** Validate the database environment and return the approved TCP target when isolation applies. */
export function assertNonProductionDatabaseIsolation(
  env: Readonly<Record<string, string | undefined>>
): { host: string; port: number } | undefined {
  if (env.VERCEL_ENV === "production" || (env.VERCEL_ENV === undefined && env.VERCEL !== "1")) {
    return;
  }

  const expectedHost = env.PREVIEW_DATABASE_HOST;
  if (!expectedHost || !hostPattern.test(expectedHost)) {
    throw new Error("PREVIEW_DATABASE_HOST must name the isolated database host.");
  }
  if (env.PROD_DATABASE_URL) {
    throw new Error("PROD_DATABASE_URL must be excluded from non-production Vercel environments.");
  }

  const productionRef = env.PRODUCTION_DATABASE_URL;
  const productionHost =
    productionRef === undefined
      ? undefined
      : parseDatabaseUrl("PRODUCTION_DATABASE_URL", productionRef).hostname;

  for (const key of databaseUrlKeys) {
    const value = env[key];
    if (value === undefined && key !== "DATABASE_URL" && key !== "DATABASE_READ_URL") continue;

    const url = parseDatabaseUrl(key, value);
    if (value === productionRef) {
      throw new Error(`${key} must not match PRODUCTION_DATABASE_URL.`);
    }
    if (url.host !== expectedHost) {
      throw new Error(`${key} must point to PREVIEW_DATABASE_HOST.`);
    }
  }

  const target = new URL(`postgresql://${expectedHost}`);
  // Reject the production host even if the credentials or database name differ.
  if (
    productionHost?.toLowerCase().replace(/\.$/, "") ===
    target.hostname.toLowerCase().replace(/\.$/, "")
  ) {
    throw new Error("PREVIEW_DATABASE_HOST must differ from the PRODUCTION_DATABASE_URL host.");
  }
  return { host: target.hostname, port: Number(target.port || 5432) };
}
