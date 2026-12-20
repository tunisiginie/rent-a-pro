"use client";

import { useRef, useState } from "react";
import { Mail, MessageSquare, Mic, Phone, Square, Video } from "lucide-react";
import { contactPro } from "@/lib/actions/consult";
import { SmsConsent } from "@/components/sms-consent";
import { Button } from "@/components/ui/button";
import { getMicStream, releaseMic } from "@/lib/mic";

// Call is the default. Text / FaceTime / email are tucked under "other ways".
// (Video chat is built in the backend but not offered yet.)
const OTHER_METHODS = [
  { id: "text", label: "Text", icon: MessageSquare },
  { id: "facetime", label: "FaceTime", icon: Video },
  { id: "email", label: "Email", icon: Mail },
] as const;

interface Rec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
}

/** "Contact this pro": issue (typed or spoken), contact, preferred method. */
export function ContactPro({
  proName,
  directoryExpertId,
  expertId,
  back,
  error,
}: {
  proName: string;
  directoryExpertId?: string;
  expertId?: string;
  back: string;
  error?: string;
}) {
  // Carry over what they told the voice orb, if anything.
  const [need, setNeed] = useState(() => {
    try {
      return typeof window === "undefined" ? "" : sessionStorage.getItem("rap_ctx") ?? "";
    } catch {
      return "";
    }
  });
  const [method, setMethod] = useState<string>("call");
  const [showOther, setShowOther] = useState(false);
  const [listening, setListening] = useState(false);
  const [pending, setPending] = useState(false);
  const recRef = useRef<Rec | null>(null);

  function talk() {
    if (listening) return recRef.current?.stop();
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    void getMicStream();
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    const base = need ? need.trimEnd() + " " : "";
    rec.onresult = (e) => {
      let t = "";
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      setNeed(base + t);
    };
    rec.onend = () => {
      setListening(false);
      releaseMic();
    };
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  const phoneMethod = method !== "email";

  return (
    <form
      id="contact"
      action={contactPro}
      onSubmit={() => setPending(true)}
      className="space-y-4 rounded-xl border border-primary/30 bg-card p-5"
    >
      <div>
        <p className="font-semibold">Contact {proName}</p>
        <p className="text-sm text-muted-foreground">
          We reach them instantly. If they don&rsquo;t answer in 1:15, we ask other pros too.
        </p>
      </div>
      {error ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm">{error}</p>
      ) : null}

      <input type="hidden" name="back" value={back} />
      {directoryExpertId ? <input type="hidden" name="directory_expert_id" value={directoryExpertId} /> : null}
      {expertId ? <input type="hidden" name="expert_id" value={expertId} /> : null}
      <input type="hidden" name="preferred" value={method} />

      <div className="relative">
        <textarea
          name="need"
          value={need}
          onChange={(e) => setNeed(e.target.value)}
          rows={4}
          required
          suppressHydrationWarning
          placeholder="What's going on? e.g. My water heater keeps shutting off after an hour."
          className="w-full rounded-lg border border-input bg-input/30 px-3 py-2 pr-12 text-base outline-none focus-visible:border-ring"
        />
        <button
          type="button"
          onClick={talk}
          aria-label={listening ? "Stop" : "Speak instead"}
          className={`absolute right-2 bottom-3 flex size-9 items-center justify-center rounded-full ${
            listening ? "bg-destructive text-white" : "bg-primary/15 text-primary"
          }`}
        >
          {listening ? <Square className="size-4" /> : <Mic className="size-4" />}
        </button>
      </div>

      <div className="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-sm">
        <Phone className="size-4 text-primary" />
        {method === "call" ? (
          <span>
            <span className="font-medium">{proName.split(/\s+/)[0]} will call you.</span>{" "}
            <button type="button" onClick={() => setShowOther((v) => !v)} className="text-primary underline-offset-2 hover:underline">
              Prefer text or email?
            </button>
          </span>
        ) : (
          <span>
            They&rsquo;ll reach you by <span className="font-medium">{method === "facetime" ? "FaceTime" : method}</span>.{" "}
            <button type="button" onClick={() => { setMethod("call"); setShowOther(false); }} className="text-primary underline-offset-2 hover:underline">
              Back to a call
            </button>
          </span>
        )}
      </div>
      {showOther && method === "call" ? (
        <div className="grid grid-cols-3 gap-2">
          {OTHER_METHODS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMethod(m.id)}
              className="flex flex-col items-center gap-1 rounded-lg border border-border px-2 py-2 text-xs"
            >
              <m.icon className="size-4" />
              {m.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <input
          name="name"
          placeholder="Your name"
          autoComplete="name"
          className="h-11 rounded-lg border border-input bg-input/30 px-3 text-base outline-none"
        />
        <input
          name="contact"
          required
          inputMode={phoneMethod ? "tel" : "email"}
          autoComplete={phoneMethod ? "tel" : "email"}
          placeholder={phoneMethod ? "Your phone number" : "Your email"}
          className="h-11 rounded-lg border border-input bg-input/30 px-3 text-base outline-none"
        />
      </div>
      {phoneMethod ? <SmsConsent /> : null}

      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Reaching them…" : `Contact ${proName.split(/\s+/)[0]}`}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Your contact info only goes to the pro who accepts.
      </p>
    </form>
  );
}
