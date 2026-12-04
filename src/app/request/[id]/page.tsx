import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AddRequestContext } from "@/components/add-request-context";

export const dynamic = "force-dynamic";

function hoursUntil(iso: string) {
  return (Date.parse(iso) - Date.now()) / 36e5;
}

const STEPS: Record<string, string> = {
  open: "Received. Matching you with a pro.",
  recruiting: "We're searching for the right pro for you.",
  matched: "A pro has your question.",
  escalated: "Still searching. We'll keep going until we find your pro.",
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

  const supabase = await createClient();
  const { data } = await supabase.rpc("get_help_request", { p_id: id });
  if (!data) notFound();
  const req = data as {
    need_text: string;
    status: string;
    due_at: string;
    answer_text: string | null;
    contacted: number;
    notes: { id: string; body: string; source: string }[];
  };
  const notes = req.notes;
  const contacted = req.contacted;
  const open = !["answered", "closed"].includes(req.status);

  const due = new Date(req.due_at);
  const hoursLeft = Math.max(0, Math.round(hoursUntil(req.due_at)));

  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <p className="text-sm text-muted-foreground">Your question</p>
      <p className="mt-1 whitespace-pre-wrap text-lg">{req.need_text}</p>
      {notes?.length ? (
        <ul className="mt-3 space-y-2 border-l-2 border-border pl-3">
          {notes.map((n) => (
            <li key={n.id} className="whitespace-pre-wrap text-sm">
              {n.body}
              <span className="ml-1.5 text-xs text-muted-foreground">
                ({n.source === "voice" ? "spoken" : "typed"})
              </span>
            </li>
          ))}
        </ul>
      ) : null}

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
            PT ({hoursLeft > 0 ? `${hoursLeft}h left` : "we're past due and still searching"}).
            {contacted ? ` We've reached out to ${contacted} pro${contacted === 1 ? "" : "s"} so far.` : ""}{" "}
            Bookmark this page to check back.
          </p>
        )}
      </div>

      {open ? (
        <div className="mt-6">
          <AddRequestContext requestId={id} />
        </div>
      ) : null}
    </div>
  );
}
