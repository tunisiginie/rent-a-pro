import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { approveExpert, rejectExpert, fetchProLogos, sendProIntros } from "@/lib/actions/admin";
import { answerHelpRequest, searchAgainNow, setHelpRequestStatus } from "@/lib/actions/help-request";
import { MIN_PROS } from "@/lib/recruiter";
import type { ExpertProfile } from "@/lib/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default async function AdminPage() {
  await requireAdmin();

  const hasServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  let pending: ExpertProfile[] = [];
  let requests: HelpRow[] = [];
  let outreach: OutreachRow[] = [];
  let notes: NoteRow[] = [];
  let asks: AskRow[] = [];
  let approvedCount = 0;
  if (hasServiceRole) {
    const admin = createAdminClient();
    const { data } = await admin
      .from("expert_profiles")
      .select("*")
      .eq("status", "pending")
      .order("created_at");
    pending = (data as ExpertProfile[]) ?? [];

    const [{ data: reqs }, { data: out }, { count }, { data: nts }, { data: ak }] = await Promise.all([
      admin
        .from("help_requests")
        .select("*")
        .not("status", "in", "(answered,closed)")
        .order("due_at")
        .limit(50),
      admin
        .from("recruit_outreach")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200),
      admin
        .from("expert_profiles")
        .select("id", { count: "exact", head: true })
        .eq("status", "approved"),
      admin
        .from("help_request_notes")
        .select("id, request_id, body, source, created_at")
        .order("created_at")
        .limit(500),
      admin
        .from("ask_log")
        .select("id, kind, text, results, path, created_at")
        .order("created_at", { ascending: false })
        .limit(150),
    ]);
    notes = (nts as NoteRow[]) ?? [];
    asks = (ak as AskRow[]) ?? [];
    requests = (reqs as HelpRow[]) ?? [];
    outreach = (out as OutreachRow[]) ?? [];
    approvedCount = count ?? 0;
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      {hasServiceRole ? (
        <section className="mb-10">
          <h1 className="text-2xl font-semibold">Open requests</h1>
          <p className="mb-4 text-sm text-muted-foreground">
            {approvedCount} approved pros on file (agent recruits whenever a request has
            fewer than {MIN_PROS} matching pros).
          </p>
          {requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open requests.</p>
          ) : (
            <div className="space-y-3">
              {requests.map((r) => {
                const hrs = hoursUntil(r.due_at);
                const log = outreach.filter((o) => o.request_id === r.id);
                const rNotes = notes.filter((n) => n.request_id === r.id);
                return (
                  <Card key={r.id}>
                    <CardContent className="space-y-3 px-4">
                      <div className="flex items-start justify-between gap-3">
                        <p className="whitespace-pre-wrap text-sm">{r.need_text}</p>
                        <Badge variant={hrs < 3 ? "destructive" : "secondary"} className="shrink-0">
                          {hrs > 0 ? `${hrs.toFixed(1)}h left` : "overdue"}
                        </Badge>
                      </div>
                      {rNotes.length ? (
                        <ul className="space-y-1 rounded-lg bg-muted/50 p-2 text-sm">
                          {rNotes.map((n) => (
                            <li key={n.id} className="whitespace-pre-wrap">
                              <span className="text-xs text-muted-foreground">
                                {n.source === "voice" ? "🎙" : "✍️"}{" "}
                              </span>
                              {n.body}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {r.requester_name ?? "Client"} · {r.requester_contact} ·{" "}
                        {r.category_slug ?? "no category"} · {r.status} · search waves: {r.recruit_runs}
                      </p>
                      {log.length ? (
                        <ul className="space-y-1 text-xs">
                          {log.map((o) => (
                            <li key={o.id}>
                              <span className="font-medium">{o.name}</span> ({o.kind}, {o.status})
                              {o.contact ? ` · ${o.contact}` : ""}
                              {o.source_url && o.source_url.startsWith("https://") ? (
                                <>
                                  {" · "}
                                  <a href={o.source_url} target="_blank" rel="noreferrer" className="underline">
                                    source
                                  </a>
                                </>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-muted-foreground">Agent hasn&rsquo;t logged anyone yet.</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {(r.status === "matched"
                          ? [["recruiting", "Resume search"], ["closed", "Close"]]
                          : [["matched", "Mark matched (stop search)"], ["closed", "Close"]]
                        ).map(([status, label]) => (
                          <form key={status} action={setHelpRequestStatus}>
                            <input type="hidden" name="request_id" value={r.id} />
                            <input type="hidden" name="status" value={status} />
                            <Button type="submit" size="sm" variant="outline">
                              {label}
                            </Button>
                          </form>
                        ))}
                      </div>
                      <form action={searchAgainNow}>
                        <input type="hidden" name="request_id" value={r.id} />
                        <Button type="submit" size="sm" variant="secondary">
                          Search again now
                        </Button>
                      </form>
                      <form action={answerHelpRequest} className="space-y-2">
                        <input type="hidden" name="request_id" value={r.id} />
                        <textarea
                          name="answer_text"
                          rows={3}
                          placeholder="Paste the pro's answer to publish it to the client"
                          className="w-full rounded-lg border border-input bg-input/30 px-3 py-2 text-sm"
                        />
                        <Button type="submit" size="sm">
                          Publish answer
                        </Button>
                      </form>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      <section className="mb-10">
        <h1 className="text-2xl font-semibold">What people asked</h1>
        <p className="mb-3 text-sm text-muted-foreground">
          Every search, voice question and request, newest first. A daily digest goes to your email at 7am.
        </p>
        {asks.length ? (
          <ul className="max-h-[28rem] divide-y divide-border overflow-y-auto rounded-xl border border-border">
            {asks.map((a) => (
              <li key={a.id} className="flex items-start gap-3 px-3 py-2 text-sm">
                <span className="w-16 shrink-0 text-xs text-muted-foreground">
                  {new Date(a.created_at).toLocaleString("en-US", {
                    timeZone: "America/Los_Angeles",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
                <Badge variant={a.kind === "request" ? "default" : "secondary"} className="shrink-0 text-xs">
                  {a.kind}
                </Badge>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{a.text}</span>
                {a.results === 0 ? (
                  <span className="shrink-0 text-xs text-destructive">no match</span>
                ) : a.results != null ? (
                  <span className="shrink-0 text-xs text-muted-foreground">{a.results}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing yet.</p>
        )}
      </section>

      <form action={fetchProLogos} className="mb-8 flex items-center justify-between gap-3 rounded-xl border border-border p-4">
        <p className="text-sm text-muted-foreground">
          Logos, emails and phones are pulled from each pro&rsquo;s website automatically every sweep.
        </p>
        <Button type="submit" size="sm" variant="outline">
          Fetch logos + contacts now
        </Button>
      </form>

      <form action={sendProIntros} className="mb-8 flex items-center justify-between gap-3 rounded-xl border border-border p-4">
        <p className="text-sm text-muted-foreground">
          Intro email to listed pros: up to 60 a day, continues automatically once started.
        </p>
        <Button type="submit" size="sm" variant="outline">
          Send intro emails
        </Button>
      </form>

      <h1 className="mb-6 text-2xl font-semibold">Pending experts</h1>

      {!hasServiceRole ? (
        <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
          Set <code>SUPABASE_SERVICE_ROLE_KEY</code> in your environment to review
          pending experts.
        </p>
      ) : pending.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing to review. 🎉</p>
      ) : (
        <div className="space-y-3">
          {pending.map((e) => (
            <Card key={e.id}>
              <CardContent className="space-y-3 px-4">
                <div className="flex gap-3">
                  <Avatar className="size-12">
                    {e.photo_url ? <AvatarImage src={e.photo_url} alt="" /> : null}
                    <AvatarFallback>
                      {e.display_name.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1">
                    <p className="font-semibold">{e.display_name}</p>
                    {e.headline ? (
                      <p className="text-sm text-muted-foreground">{e.headline}</p>
                    ) : null}
                    {e.bio ? <p className="mt-1 text-sm">{e.bio}</p> : null}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {e.specialties.map((s) => (
                        <Badge key={s} variant="secondary" className="text-xs">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <form action={approveExpert}>
                    <input type="hidden" name="expert_id" value={e.id} />
                    <Button type="submit" size="sm">
                      Approve
                    </Button>
                  </form>
                  <form action={rejectExpert}>
                    <input type="hidden" name="expert_id" value={e.id} />
                    <Button type="submit" size="sm" variant="outline">
                      Reject
                    </Button>
                  </form>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

type HelpRow = {
  id: string;
  need_text: string;
  category_slug: string | null;
  requester_name: string | null;
  requester_contact: string;
  status: string;
  due_at: string;
  recruit_runs: number;
};

type AskRow = {
  id: string;
  kind: string;
  text: string;
  results: number | null;
  path: string | null;
  created_at: string;
};

type NoteRow = {
  id: string;
  request_id: string;
  body: string;
  source: string;
  created_at: string;
};

type OutreachRow = {
  id: string;
  request_id: string | null;
  kind: string;
  name: string;
  contact: string | null;
  source_url: string | null;
  status: string;
};

function hoursUntil(iso: string) {
  return (Date.parse(iso) - Date.now()) / 36e5;
}
