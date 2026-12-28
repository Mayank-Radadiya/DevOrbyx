import { NextResponse, type NextRequest } from "next/server";
import { toggleFeatureAsInternalService } from "@/lib/features";

export const dynamic = "force-dynamic";

/** Toggles a global flag or organization override using the internal service credential. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const { status, body } = await toggleFeatureAsInternalService(req);
    return NextResponse.json(body, { status });
  } catch (error) {
    console.error("[Internal Features API] Toggle failed:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
