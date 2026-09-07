import crypto from "node:crypto";

/**
 * SOC 2 audit-archive cold-storage helpers for the web tier (Task 184).
 *
 * Mirrors the SigV4 pre-signing in `apps/api/app/activities/data_export.py`
 * (the worker side). The auditor retrieval route builds pre-signed GET URLs
 * over the S3-compatible archive bucket. In production the web service must
 * run with the archive's read-credentials (s3:GetObject) — PutObject creds
 * stay with the Temporal worker for least-privilege separation.
 */

export interface ArchiveConfig {
  bucket: string;
  endpointUrl?: string;
  region: string;
  accessKey?: string;
  secretKey?: string;
  expiresInSeconds: number;
}

export function getArchiveConfig(): ArchiveConfig {
  return {
    bucket: process.env.S3_ARCHIVE_BUCKET?.trim() || "devorbyx-audit-archive",
    endpointUrl: process.env.S3_ARCHIVE_ENDPOINT_URL?.trim() || undefined,
    region: process.env.S3_ARCHIVE_REGION?.trim() || "us-east-1",
    accessKey: process.env.S3_ARCHIVE_ACCESS_KEY?.trim() || undefined,
    secretKey: process.env.S3_ARCHIVE_SECRET_KEY?.trim() || undefined,
    expiresInSeconds: Number(process.env.AUDIT_ARCHIVE_PRESIGN_EXPIRES_SECONDS || 86400),
  };
}

function hmac(secret: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", secret).update(data).digest();
}

/** Signing key derivation, following AWS SigV4's 4-stage k-signing. */
function signingKey(secretKey: string, dateStamp: string, region: string, service: string): Buffer {
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, "aws4_request");
}

/**
 * Builds an AWS SigV4 pre-signed GET URL for an archived log object.
 * When credentials are absent (local dev) it returns a deterministic mock URL
 * with the same shape, mirroring the python helper's mock-signature fallback.
 */
export function buildArchiveDownloadUrl(
  key: string,
  config: ArchiveConfig = getArchiveConfig()
): string {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const expires = config.expiresInSeconds;

  const base = config.endpointUrl ?? `https://${config.bucket}.s3.${config.region}.amazonaws.com`;

  if (!config.accessKey || !config.secretKey) {
    const mockSig = crypto
      .createHash("sha256")
      .update(`${config.bucket}/${key}:${dateStamp}:${expires}`)
      .digest("hex");
    return (
      `${base}/${encodeURIComponent(key)}?X-Amz-Algorithm=AWS4-HMAC-SHA256` +
      `&X-Amz-Expires=${expires}&X-Amz-Date=${amzDate}&X-Amz-Signature=${mockSig}`
    );
  }

  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const canonicalQuerystring = [
    "X-Amz-Algorithm=AWS4-HMAC-SHA256",
    `X-Amz-Credential=${encodeURIComponent(`${config.accessKey}/${scope}`)}`,
    `X-Amz-Date=${amzDate}`,
    `X-Amz-Expires=${expires}`,
    "X-Amz-SignedHeaders=host",
  ].join("&");

  const host = config.endpointUrl
    ? config.endpointUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")
    : `${config.bucket}.s3.${config.region}.amazonaws.com`;

  const canonicalRequest = [
    "GET",
    `/${encodeURIComponent(key)}`,
    canonicalQuerystring,
    `host:${host}`,
    "",
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    crypto.createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n");

  const signature = hmac(
    signingKey(config.secretKey, dateStamp, config.region, "s3"),
    stringToSign
  ).toString("hex");

  return `${base}/${encodeURIComponent(key)}?${canonicalQuerystring}&X-Amz-Signature=${signature}`;
}

/** Enumerates archive object keys covering a [startDate, endDate] month range. */
export function archiveKeysForRange(
  orgId: string,
  startDate: Date,
  endDate: Date,
  { audit = true, compliance = true } = {}
): string[] {
  const keys: string[] = [];
  const cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1));
  const end = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 1));
  while (cursor <= end) {
    const y = cursor.getUTCFullYear();
    const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
    if (audit) keys.push(`audit-logs/org_${orgId}/${y}/${m}/logs.jsonl.gz`);
    if (compliance) keys.push(`compliance-logs/system/${y}/${m}/logs.jsonl.gz`);
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return keys;
}
