import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgMemberships, users } from "@/db";
import {
  extractEmailDomain,
  findActiveConnectionByDomain,
  isSsoDomainApprovedForOrg,
} from "@/lib/sso/connections";
import {
  getAppBaseUrl,
  getJacksonService,
  getSsoCallbackUrl,
  getSsoProduct,
  SSO_VERIFIER_COOKIE,
  SSO_VERIFIER_COOKIE_OPTIONS,
} from "@/lib/sso/jackson";
import { attachSsoSession } from "@/lib/sso/session";

export const dynamic = "force-dynamic";

const AUTH_REJECTED = "SSO sign-in rejected: the identity provider response could not be trusted.";

/**
 * ACS / OIDC redirect endpoint. Jackson validates the IdP response's signature
 * against the connection's stored metadata and its own session store (which
 * binds the response to a server-initiated request — RelayState CSRF guard).
 * Only then do we trust `profile.email`, JIT-provision the user, and mint a
 * standard platform session. Any validation failure rejects the login without
 * touching the database.
 */
async function exchangeCodeForProfile(code: string, verifier: string) {
  const jackson = await getJacksonService();

  const tokenRes = await jackson.oauthController.token({
    grant_type: "authorization_code",
    code,
    redirect_uri: getSsoCallbackUrl(),
    code_verifier: verifier,
  });

  return jackson.oauthController.userInfo(tokenRes.access_token);
}

async function handleCallback(
  request: NextRequest,
  samlResponse: string | null,
  relayState: string | null
): Promise<NextResponse> {
  const verifier = request.cookies.get(SSO_VERIFIER_COOKIE)?.value;
  if (!verifier) {
    return NextResponse.json({ error: AUTH_REJECTED }, { status: 401 });
  }

  try {
    const jackson = await getJacksonService();

    let redirectUrl: string | undefined;
    if (samlResponse) {
      // Required: binds the assertion to a server-initiated auth request
      // (RelayState CSRF guard). Missing/unknown → Jackson rejects below.
      if (!relayState) {
        return NextResponse.json({ error: AUTH_REJECTED }, { status: 401 });
      }
      const result = await jackson.oauthController.samlResponse({
        SAMLResponse: samlResponse,
        RelayState: relayState,
      });
      redirectUrl = result.redirect_url;
    } else {
      const query = Object.fromEntries(request.nextUrl.searchParams.entries());
      const result = await jackson.oauthController.oidcAuthzResponse(query);
      redirectUrl = result.redirect_url;
    }

    if (!redirectUrl) {
      return NextResponse.json({ error: AUTH_REJECTED }, { status: 401 });
    }

    const code = new URL(redirectUrl).searchParams.get("code");
    if (!code) {
      return NextResponse.json({ error: AUTH_REJECTED }, { status: 401 });
    }

    const profile = await exchangeCodeForProfile(code, verifier);
    if (!profile?.email) {
      return NextResponse.json({ error: AUTH_REJECTED }, { status: 401 });
    }

    // Jackson supplies the initiating tenant and product from its own session.
    // A profile's email alone cannot establish which organization authorized it.
    const domain = extractEmailDomain(profile.email);
    if (
      !domain ||
      profile.requested?.tenant !== domain ||
      profile.requested?.product !== getSsoProduct()
    ) {
      return NextResponse.json({ error: AUTH_REJECTED }, { status: 403 });
    }

    const connection = await findActiveConnectionByDomain(domain);
    if (
      !connection ||
      connection.tenant !== domain ||
      !isSsoDomainApprovedForOrg(domain, connection.orgId)
    ) {
      return NextResponse.json({ error: AUTH_REJECTED }, { status: 403 });
    }

    const user = await jitProvisionUser(profile, connection.orgId);

    const res = NextResponse.redirect(new URL("/dashboard", getAppBaseUrl()), { status: 302 });
    await attachSsoSession(request, res, user.id);
    res.cookies.set(SSO_VERIFIER_COOKIE, "", { ...SSO_VERIFIER_COOKIE_OPTIONS, maxAge: 0 });
    return res;
  } catch (error) {
    console.error("[sso/callback] rejected IdP response:", error);
    return NextResponse.json({ error: AUTH_REJECTED }, { status: 401 });
  }
}

/** Reads SAML POST fields from query params or the urlencoded body, once. */
async function extractSamlPostFields(
  request: NextRequest
): Promise<{ samlResponse: string | null; relayState: string | null }> {
  const fromQuery = request.nextUrl.searchParams;
  const samlResponse = fromQuery.get("SAMLResponse");
  const relayState = fromQuery.get("RelayState");
  if (samlResponse && relayState) {
    return { samlResponse, relayState };
  }
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("application/x-www-form-urlencoded")) {
      return { samlResponse, relayState };
    }
    const form = await request.formData();
    const formSaml = form.get("SAMLResponse");
    const formRelay = form.get("RelayState");
    return {
      samlResponse: typeof formSaml === "string" && !samlResponse ? formSaml : samlResponse,
      relayState: typeof formRelay === "string" && !relayState ? formRelay : relayState,
    };
  } catch {
    return { samlResponse, relayState };
  }
}

type ProfileInput = { email: string; firstName?: string; lastName?: string };

/**
 * Finds the user by asserted email or creates one just-in-time. SSO users have
 * no GitHub identity, so a unique synthetic githubId is synthesized (the column
 * is NOT NULL UNIQUE). The user is attached to the SSO organization as a
 * contributor unless a membership already exists.
 */
async function jitProvisionUser(
  profile: ProfileInput,
  orgId: string
): Promise<typeof users.$inferSelect> {
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.email, profile.email.toLowerCase()))
    .limit(1);

  let user = existing ?? null;

  if (!user) {
    const displayName =
      [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim() ||
      profile.email.split("@")[0];

    const [created] = await db
      .insert(users)
      .values({
        id: crypto.randomUUID(),
        email: profile.email.toLowerCase(),
        // better-auth maps its `name` field onto this column
        githubUsername: displayName || "sso-user",
        githubId: `sso_${crypto.randomUUID()}`,
        emailVerified: true,
      })
      .returning();
    user = created;
  }

  await db
    .insert(orgMemberships)
    .values({ orgId, userId: user.id, role: "contributor" })
    .onConflictDoNothing();

  return user;
}

/** Completes an OIDC sign-in for the initiating browser. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleCallback(request, null, null);
}

/** Completes a SAML sign-in for the initiating browser. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const { samlResponse, relayState } = await extractSamlPostFields(request);
  return handleCallback(request, samlResponse, relayState);
}
