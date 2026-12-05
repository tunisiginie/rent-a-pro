"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, MessageSquare, Radio } from "lucide-react";

type Status = {
  id: string;
  need: string;
  preferred: string;
  status: "reaching" | "accepted" | "cancelled" | "done";
  created_at: string;
  accepted_at: string | null;
  escalated: boolean;
  reachedCount: number;
  acceptedBy: string | null;
  messages: { from: string; text: string; at: string | null }[];
};

const METHOD: Record<string, string> = {
  call: "a phone call",
  text: "a text",
  facetime: "FaceTime",
  email: "email",
  video: "a video chat",
};

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Live view for the client: timer, who's been reached, and the moment a pro accepts. */
export function ConsultStatus({ initial, proName }: { initial: Status; proName: string | null }) {
  const [s, setS] = useState(initial);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let stop = false;
    const poll = async () => {
      try {
        const r = await fetch(`/api/consult/${initial.id}`, { cache: "no-store" });
        if (r.ok && !stop) setS(await r.json());
      } catch {
        /* keep trying */
      }
    };
    const t = setInterval(poll, 4000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [initial.id]);

  const elapsed = now - Date.parse(s.created_at);
  const accepted = s.status === "accepted";

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between rounded-xl border border-border p-4">
        <div className="flex items-center gap-3">
          {accepted ? (
            <CheckCircle2 className="size-6 text-success" />
          ) : (
            <Loader2 className="size-6 animate-spin text-primary" />
          )}
          <div>
            <p className="font-semibold">
              {accepted
                ? `${s.acceptedBy ?? "Your pro"} accepted. They'll reach you ASAP.`
                : s.escalated
                  ? "Reaching more pros for you"
                  : `Reaching ${proName ?? "your pro"}…`}
            </p>
            <p className="text-sm text-muted-foreground">
              {accepted
                ? `Expect ${METHOD[s.preferred] ?? "a call"} shortly.`
                : s.escalated
                  ? `${s.reachedCount} pros notified. First to accept gets it.`
                  : "If they don't answer within 1:15, we'll ask other pros too."}
            </p>
          </div>
        </div>
        <span className="font-mono text-2xl tabular-nums">{clock(elapsed)}</span>
      </div>

      {s.messages.length ? (
        <div className="space-y-2">
          {s.messages.map((m, i) => (
            <div key={i} className="flex gap-2 rounded-lg bg-muted/50 p-3 text-sm">
              <MessageSquare className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <p>
                <span className="font-medium">{m.from}:</span> {m.text}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="rounded-xl border border-border p-4">
        <p className="text-xs text-muted-foreground">Your request</p>
        <p className="mt-1 whitespace-pre-wrap">{s.need}</p>
      </div>

      {!accepted ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Radio className="size-3.5" /> Keep this page open, or just watch for {METHOD[s.preferred] ?? "a call"}.
        </p>
      ) : null}
    </div>
  );
}
