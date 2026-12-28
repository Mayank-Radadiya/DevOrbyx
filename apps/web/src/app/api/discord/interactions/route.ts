import { NextResponse, type NextRequest } from "next/server";
import {
  handleDiscordInteraction,
  parseInteraction,
  verifyDiscordRequest,
} from "@/lib/discord/interactions";

export const dynamic = "force-dynamic";

/**
 * POST /api/discord/interactions — Discord interactions webhook (Task 177).
 *
 * Unauthenticated by session; trust comes from the Ed25519 signature
 * (`X-Signature-Ed25519` over `timestamp + rawBody`) verified against
 * DISCORD_PUBLIC_KEY before any parsing or DB access. Button clicks route
 * to the same Task 70 Temporal signals as dashboard/Slack/email, with a
 * Maintainer+ role check on the linked Discord account.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const signature = req.headers.get("x-signature-ed25519");
  const timestamp = req.headers.get("x-signature-timestamp");
  const publicKey = process.env.DISCORD_PUBLIC_KEY;
  if (!signature || !timestamp || !publicKey) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return NextResponse.json({ error: "Failed to read request body" }, { status: 400 });
  }

  if (
    !verifyDiscordRequest({ publicKeyHex: publicKey, signatureHex: signature, timestamp, rawBody })
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }
  const interaction = parseInteraction(body);
  if (!interaction) {
    return NextResponse.json({ error: "Invalid interaction payload" }, { status: 400 });
  }

  try {
    return NextResponse.json(await handleDiscordInteraction(interaction), { status: 200 });
  } catch (error) {
    console.error("[discord interactions]", error);
    return NextResponse.json(
      { type: 4, data: { content: "Something went wrong. Try again.", flags: 64 } },
      { status: 200 }
    );
  }
}
