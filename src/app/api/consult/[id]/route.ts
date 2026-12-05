import { NextResponse } from "next/server";
import { consultStatus } from "@/lib/consult";

export const dynamic = "force-dynamic";

/** Polled by the client's status page every few seconds; also drives the 1:15 escalation. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const s = await consultStatus(id);
  if (!s) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(s, { headers: { "cache-control": "no-store" } });
}
