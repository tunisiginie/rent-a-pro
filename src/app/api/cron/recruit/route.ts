import { NextResponse, type NextRequest } from "next/server";
import { sweepRequests } from "@/lib/recruiter";

export const maxDuration = 300;

// Hourly sweep (Vercel Cron, or any scheduler that sends the secret).
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const results = await sweepRequests();
  return NextResponse.json({ ok: true, results });
}
