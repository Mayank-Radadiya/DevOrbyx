import { createHash } from "node:crypto";
import { symmetricDecodeJWT, symmetricEncodeJWT } from "better-auth/crypto";
import { auth } from "./auth";
import type { AuthSessionData } from "./auth-utils";

export const REQUEST_SESSION_HEADER = "x-devorbyx-request-session";

const SESSION_HANDOFF_SALT = "devorbyx-request-session";
const SESSION_HANDOFF_SECONDS = 30;

type Serialized<T> = T extends Date ? string : { [Key in keyof T]: Serialized<T[Key]> };
type SessionHandoff = Serialized<AuthSessionData> & { credentials: string; exp: number };

function credentialHash(headers: Headers): string {
  return createHash("sha256")
    .update(JSON.stringify([headers.get("cookie"), headers.get("authorization")]))
    .digest("base64url");
}

function restoreOptionalDate(value: string | null | undefined): Date | null | undefined {
  return typeof value === "string" ? new Date(value) : value;
}

/** Seals a validated session for the upstream render of this request. */
export async function sealRequestSession(
  session: AuthSessionData,
  headers: Headers
): Promise<string> {
  const { secretConfig } = await auth.$context;
  return symmetricEncodeJWT(
    { ...session, credentials: credentialHash(headers) },
    secretConfig,
    SESSION_HANDOFF_SALT,
    SESSION_HANDOFF_SECONDS
  );
}

/** Reads an authenticated handoff only while it is fresh and bound to the incoming credentials. */
export async function readRequestSession(headers: Headers): Promise<AuthSessionData | null> {
  const envelope = headers.get(REQUEST_SESSION_HEADER);
  if (!envelope) return null;

  const { secretConfig } = await auth.$context;
  const handoff = await symmetricDecodeJWT<SessionHandoff>(
    envelope,
    secretConfig,
    SESSION_HANDOFF_SALT
  );
  if (
    !handoff ||
    !(handoff.exp * 1000 > Date.now()) ||
    handoff.credentials !== credentialHash(headers)
  ) {
    return null;
  }

  const { user, session } = handoff;
  const expiresAt = new Date(session.expiresAt);
  if (!(expiresAt.getTime() > Date.now())) return null;

  return {
    user: {
      ...user,
      createdAt: new Date(user.createdAt),
      updatedAt: new Date(user.updatedAt),
      deletedAt: restoreOptionalDate(user.deletedAt),
      tosAcceptedAt: restoreOptionalDate(user.tosAcceptedAt),
      privacyAcceptedAt: restoreOptionalDate(user.privacyAcceptedAt),
    },
    session: {
      ...session,
      createdAt: new Date(session.createdAt),
      updatedAt: new Date(session.updatedAt),
      expiresAt,
    },
  };
}
