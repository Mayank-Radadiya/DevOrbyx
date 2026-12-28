import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import {
  SSO_DOMAIN_PATTERN,
  extractEmailDomain,
  findActiveConnectionByDomain,
} from "@/lib/sso/connections";
import {
  getJacksonService,
  getSsoCallbackUrl,
  getSsoProduct,
  SSO_VERIFIER_COOKIE,
  SSO_VERIFIER_COOKIE_OPTIONS,
} from "@/lib/sso/jackson";

export const dynamic = "force-dynamic";

const SSO_NOT_CONFIGURED =
  "Single sign-on is not configured for your email domain. Sign in with your usual method.";
const SSO_UNAVAILABLE = "Single sign-on could not be started. Please try again.";

/**
 * SSO entry point: given an email (or bare domain), resolves the corporate
 * IdP connection and redirects the browser to it. Jackson's session store
 * binds the redirect to this server-initiated request, which is what the
 * callback validates against (CSRF / RelayState protection).
 */
async function handleInit(request: NextRequest): Promise<NextResponse> {
  let emailOrDomain: string | null =
    request.nextUrl.searchParams.get("email") ??
    request.nextUrl.searchParams.get("tenant") ??
    request.nextUrl.searchParams.get("domain");

  if (!emailOrDomain) {
    try {
      const body = (await request.json()) as { email?: string; tenant?: string };
      emailOrDomain = body.email ?? body.tenant ?? null;
    } catch {
      emailOrDomain = null;
    }
  }

  if (typeof emailOrDomain !== "string" || !emailOrDomain) {
    return NextResponse.json({ error: "email or tenant is required" }, { status: 400 });
  }

  let domain = emailOrDomain.toLowerCase().trim();
  if (domain.includes("@")) {
    domain = extractEmailDomain(domain) ?? "";
  } else if (!SSO_DOMAIN_PATTERN.test(domain)) {
    domain = "";
  }
  if (!domain) {
    return NextResponse.json({ error: "A valid email or domain is required" }, { status: 400 });
  }

  try {
    const connection = await findActiveConnectionByDomain(domain);
    if (!connection) {
      return NextResponse.json({ error: SSO_NOT_CONFIGURED }, { status: 404 });
    }

    const jackson = await getJacksonService();
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const { redirect_url } = await jackson.oauthController.authorize({
      client_id: "dummy",
      tenant: connection.tenant,
      product: getSsoProduct(),
      response_type: "code",
      redirect_uri: getSsoCallbackUrl(),
      state: crypto.randomUUID(),
      code_challenge: challenge,
      code_challenge_method: "S256",
    } as Parameters<typeof jackson.oauthController.authorize>[0]);

    if (!redirect_url) {
      return NextResponse.json({ error: SSO_UNAVAILABLE }, { status: 502 });
    }

    const response = NextResponse.redirect(redirect_url, { status: 302 });
    response.cookies.set(SSO_VERIFIER_COOKIE, verifier, {
      ...SSO_VERIFIER_COOKIE_OPTIONS,
      maxAge: 600,
    });
    return response;
  } catch (error) {
    console.error("[sso/init] failed to start SSO:", error);
    return NextResponse.json({ error: SSO_UNAVAILABLE }, { status: 502 });
  }
}

/** Starts browser-initiated SSO using a query parameter. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleInit(request);
}

/** Starts browser-initiated SSO using a submitted email or tenant. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  return handleInit(request);
}
