"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Check, Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { addRequestContext } from "@/lib/actions/help-request";
import { Button } from "@/components/ui/button";
import { VoiceMeter } from "@/components/voice-meter";
import { getMicStream, releaseMic } from "@/lib/mic";

// Minimal Web Speech API typings (not in the standard DOM lib).
interface ResultLike {
  0: { transcript: string };
  isFinal: boolean;
}
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ResultLike> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
type RecognitionCtor = new () => RecognitionLike;

const noopSubscribe = () => () => {};

function getCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Lets the client add more details to an open request: tap the globe and talk
 * (dictation fills the box) or just type. Saved details go into every search
 * wave and every outreach message.
 */
export function AddRequestContext({ requestId }: { requestId: string }) {
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [usedVoice, setUsedVoice] = useState(false);
  const [voiceFailed, setVoiceFailed] = useState(false);
  const supported = useSyncExternalStore(
    noopSubscribe,
    () => Boolean(getCtor()),
    () => false,
  );
  const hasVoice = supported && !voiceFailed;
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const recRef = useRef<RecognitionLike | null>(null);
  const baseRef = useRef("");

  useEffect(() => () => recRef.current?.abort(), []);

  function start() {
    const Ctor = getCtor();
    if (!Ctor) {
      setVoiceFailed(true);
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    baseRef.current = text ? text.trimEnd() + " " : "";
    let finals = "";
    rec.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finals += r[0].transcript;
        else live += r[0].transcript;
      }
      setText(baseRef.current + finals);
      setInterim(live);
    };
    rec.onerror = () => {};
    rec.onend = () => {
      releaseMic();
      setListening(false);
      setInterim("");
    };
    recRef.current = rec;
    setSaved(false);
    setUsedVoice(true);
    setListening(true);
    void getMicStream(); // shared with the meter: one permission prompt
    rec.start();
  }

  function stop() {
    recRef.current?.stop();
  }

  function submit() {
    const body = text.trim();
    if (body.length < 3) return;
    stop();
    const fd = new FormData();
    fd.set("request_id", requestId);
    fd.set("body", body);
    fd.set("source", usedVoice ? "voice" : "text");
    startTransition(async () => {
      try {
        const res = await addRequestContext(fd);
        if (res && "error" in res) {
          toast.error(res.error);
          return;
        }
        setText("");
        setUsedVoice(false);
        setSaved(true);
        toast.success("Added. We're sharing it with the pros we reach out to.");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Something went wrong.");
      }
    });
  }

  return (
    <div className="rounded-xl border border-border p-5">
      <p className="font-semibold">Add more details</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Anything helps: model numbers, what you&rsquo;ve tried, timing, budget.
        {hasVoice ? " Tap the globe to talk, or type below." : ""}
      </p>

      {hasVoice ? (
        <div className="mt-4 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={listening ? stop : start}
            aria-label={listening ? "Stop recording" : "Talk to add details"}
            className="group relative flex size-32 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {listening ? (
              <span className="absolute size-28 rounded-full bg-primary/25 orb-ring" />
            ) : null}
            <span className={`relative size-28 ${listening ? "orb-alive-fast" : "orb-alive"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/orb.png"
                alt=""
                className="size-full object-contain"
                style={{
                  filter: `drop-shadow(0 0 ${listening ? 22 : 14}px rgba(56,189,248,${listening ? 0.6 : 0.4}))`,
                }}
              />
              <span
                className={`absolute inset-0 flex items-center justify-center text-white transition-opacity ${
                  listening ? "opacity-90" : "opacity-0 group-hover:opacity-80"
                }`}
              >
                {listening ? <Square className="size-6 drop-shadow" /> : <Mic className="size-7 drop-shadow" />}
              </span>
            </span>
          </button>
          {listening ? (
            <>
              <VoiceMeter active />
              <p className="text-xs text-muted-foreground">Listening&hellip; tap the globe to stop</p>
            </>
          ) : null}
        </div>
      ) : null}

      <textarea
        value={listening && interim ? `${text}${text ? " " : ""}${interim}` : text}
        onChange={(e) => {
          setText(e.target.value);
          setSaved(false);
        }}
        readOnly={listening}
        rows={4}
        maxLength={2000}
        placeholder="e.g. It started after the power went out. It's in a garage, and I can send photos."
        className="mt-4 w-full rounded-lg border border-input bg-input/30 px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      />

      <Button
        type="button"
        onClick={submit}
        disabled={pending || text.trim().length < 3}
        className="mt-3 w-full"
      >
        {pending ? "Adding…" : "Add to my request"}
      </Button>
      {saved ? (
        <p className="mt-2 flex items-center justify-center gap-1.5 text-sm text-success">
          <Check className="size-4" /> Added to your request.
        </p>
      ) : null}
    </div>
  );
}
