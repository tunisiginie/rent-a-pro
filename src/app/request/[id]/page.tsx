import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function hoursUntil(iso: string) {
  return (Date.parse(iso) - Date.now()) / 36e5;
}

const STEPS: Record<string, string> = {
  open: "Received. Matching you with a pro.",
  recruiting: "Received. We're lining up the right pro for you.",
  matched: "A pro has your question.",
  escalated: "A pro has your question.",
  answered: "Answered.",
  closed: "Closed.",
};

export default async function RequestStatusPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const admin = createAdminClient();
  const { data: req } = await admin
    .from("help_requests")
    .select("need_text, status, due_at, answer_text, answered_at, created_at")
    .eq("id", id)
    .single();
  if (!req) notFound();

  const due = new Date(req.due_at);
  const hoursLeft = Math.max(0, Math.round(hoursUntil(req.due_at)));

  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <p className="text-sm text-muted-foreground">Your question</p>
      <p className="mt-1 whitespace-pre-wrap text-lg">{req.need_text}</p>

      <div className="mt-8 rounded-xl border border-border p-5">
        <p className="font-semibold">{STEPS[req.status] ?? "In progress."}</p>
        {req.status === "answered" && req.answer_text ? (
          <p className="mt-3 whitespace-pre-wrap">{req.answer_text}</p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            Answer due by{" "}
            {due.toLocaleString("en-US", {
              timeZone: "America/Los_Angeles",
              weekday: "short",
              hour: "numeric",
              minute: "2-digit",
            })}{" "}
            PT ({hoursLeft}h left). Bookmark this page to check back.
          </p>
        )}
      </div>
    </div>
  );
}
