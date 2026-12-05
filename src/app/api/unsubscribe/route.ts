import { NextResponse, type NextRequest } from "next/server";
import { optOut } from "@/lib/unsubscribe";

// RFC 8058 one-click unsubscribe (mail apps POST here from the List-Unsubscribe header).
export async function POST(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const t = request.nextUrl.searchParams.get("t") ?? "";
  const ok = await optOut(id, t);
  return NextResponse.json({ ok }, { status: ok ? 200 : 400 });
}
