import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

/** Connection check. Shows only non-secret facts: which host, key kind, and query errors. */
export async function GET() {
  const keyKind = (k?: string) =>
    !k ? "missing" : k.startsWith("eyJ") ? `jwt(${k.length})` : `${k.slice(0, 10)}…(${k.length})`;
  const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { count, error } = await anon.from("categories").select("*", { count: "exact", head: true });
  let service: string = "missing";
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    const r = await admin.from("help_requests").select("id", { count: "exact", head: true });
    service = r.error ? `error: ${r.error.message}` : "ok";
  }
  return NextResponse.json({
    url_host: new URL(SUPABASE_URL).host,
    url_from_env: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    anon_from_env: Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    anon_key: keyKind(SUPABASE_ANON_KEY),
    anon_query: error ? `error: ${error.message}` : `ok, ${count} categories`,
    service_role: keyKind(process.env.SUPABASE_SERVICE_ROLE_KEY).replace(/^(.{0,6}).*?(\(\d+\))$/, "$1…$2"),
    service_query: service,
    anthropic_key: Boolean(process.env.ANTHROPIC_API_KEY),
    resend_key: Boolean(process.env.RESEND_API_KEY),
    recruit_from: Boolean(process.env.RECRUIT_FROM_EMAIL),
  });
}
