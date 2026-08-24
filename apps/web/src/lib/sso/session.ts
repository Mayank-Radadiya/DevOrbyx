import type { NextRequest, NextResponse } from "next/server";
import { setSessionCookie } from "better-auth/cookies";
import { auth } from "@/lib/auth";

/**
 * Minimal GenericEndpointContext shim that lets us reuse Better Auth's own
 * `setSessionCookie` from a plain Next.js route handler. Cookie writes are
 * applied to the outgoing NextResponse; reads come from the incoming request.
 *
 * `getSignedCookie` intentionally returns null: it is only consulted to
 * detect a "remember me" preference, and SSO logins always mint a standard
 * (non-remembered) session.
 */
async function createEndpointContext(
  req: NextRequest,
  res: NextResponse
): Promise<Parameters<typeof setSessionCookie>[0]> {
  const context = await auth.$context;

  const parsedRequestCookies = new Map<string, string>();
  const cookieHeader = req.headers.get("cookie");
  if (cookieHeader) {
    for (const part of cookieHeader.split(";")) {
      const idx = part.indexOf("=");
      if (idx > -1) {
        try {
          parsedRequestCookies.set(
            part.slice(0, idx).trim(),
            decodeURIComponent(part.slice(idx + 1).trim())
          );
        } catch {
          parsedRequestCookies.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
        }
      }
    }
  }

  type CookieOptions = Record<string, unknown>;

  return {
    context,
    headers: req.headers,
    getSignedCookie: async () => null,
    // Mirrors better-call's serializeSignedCookie: value.signature with an
    // HMAC-SHA256 base64 signature over the value.
    setSignedCookie: async (
      key: string,
      value: string,
      signingSecret: string,
      options?: CookieOptions
    ) => {
      const encoder = new TextEncoder();
      const cryptoKey = await crypto.subtle.importKey(
        "raw",
        encoder.encode(signingSecret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );
      const signatureBuffer = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(value));
      const signature = btoa(String.fromCharCode(...new Uint8Array(signatureBuffer)));
      const signedValue = `${value}.${signature}`;
      res.cookies.set({ name: key, value: signedValue, ...(options ?? {}) });
    },
    setCookie: (key: string, value: string, options?: CookieOptions) => {
      res.cookies.set({ name: key, value, ...(options ?? {}) });
    },
  } as unknown as Parameters<typeof setSessionCookie>[0];
}

/**
 * Creates a Better Auth session for `userId` and attaches its signed cookie
 * to the redirect response. Used by the SSO callback after successful
 * identity provider validation and JIT provisioning.
 */
export async function attachSsoSession(
  req: NextRequest,
  res: NextResponse,
  userId: string
): Promise<void> {
  const context = await auth.$context;
  const userRow = await context.internalAdapter.findUserById(userId);
  if (!userRow) {
    throw new Error(`Cannot mint SSO session: user ${userId} not found`);
  }
  const session = await context.internalAdapter.createSession(userRow.id, false);
  const ctx = await createEndpointContext(req, res);
  await setSessionCookie(ctx, { session, user: userRow });
}
