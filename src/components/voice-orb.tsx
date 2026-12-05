"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mic, X, Send } from "lucide-react";
import { pushRecentSearch } from "@/lib/recents";
import { logExperimentEvent } from "@/lib/actions/experiment";
import { VoiceMeter } from "@/components/voice-meter";
import { getMicStream, releaseMic } from "@/lib/mic";

// Rotating prompt under the orb at rest, so it's obvious what to do.
const PROMPTS = ["What's your problem?", "What do you need?", "Your problem is my command."];

function RotatingPrompt() {
  const [i, setI] = useState(0);
  const [show, setShow] = useState(true);
  useEffect(() => {
    const id = setInterval(() => {
      setShow(false);
      setTimeout(() => {
        setI((n) => (n + 1) % PROMPTS.length);
        setShow(true);
      }, 500);
    }, 5000);
    return () => clearInterval(id);
  }, []);
  return (
    <p
      aria-live="polite"
      className={`min-h-7 text-center text-lg font-medium text-foreground/90 transition-all duration-500 sm:text-xl ${
        show ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"
      }`}
    >
      {PROMPTS[i]}
    </p>
  );
}

// How long the user can pause mid-thought before the turn ends.
const SILENCE_MS = 5000;
// Hard cap on one turn: iPhone Safari can keep firing results forever in continuous mode.
const MAX_TURN_MS = 25000;

// Minimal Web Speech API typings (not in the standard DOM lib).
interface SpeechRecognitionResultLike {
  0: { transcript: string };
  isFinal: boolean;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

type Turn = { role: "user" | "assistant"; content: string };
type OrbState = "idle" | "listening" | "thinking" | "speaking";

// Obvious page commands resolve instantly on the device, no AI round trip.
const QUICK_ROUTES: [RegExp, string, string][] = [
  [/^(go |take me )?back( please)?$/, "back", ""],
  [/\bscroll (all the way )?(to the )?top\b/, "scroll:top", ""],
  [/\bscroll (all the way )?(to the )?bottom\b/, "scroll:bottom", ""],
  [/\bscroll up\b/, "scroll:up", ""],
  [/\bscroll( down)?\b/, "scroll:down", ""],
  [/\b(billing|payments?|receipts?|my bookings?|appointments?)\b/, "/bookings", "Opening your bookings."],
  [/\b(dashboard|payouts?|earnings|my availability)\b/, "/dashboard", "Opening your dashboard."],
  [/\b(become (a|an) (pro|expert)|join as a pro)\b/, "/become-an-expert", "Here's how to join as a pro."],
  [/\badmin\b/, "/admin", "Opening admin."],
  [/\b(log ?in|sign in)\b/, "/login", ""],
  [/\bsign ?up\b/, "/signup", ""],
  [/\b(log ?out|sign ?out)\b/, "/auth/signout", ""],
  [/^(go |take me )?(to )?(the )?home( page)?( please)?$/, "/", ""],
];

function quickRoute(text: string): { path: string; say: string } | null {
  const t = text.toLowerCase().trim();
  if (t.split(/\s+/).length > 6) return null; // longer sentences go to the AI
  for (const [re, path, say] of QUICK_ROUTES) if (re.test(t)) return { path, say };
  return null;
}

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceOrb({
  variant,
  autoStart = false,
  onClose,
}: {
  variant: string;
  /** Start listening as soon as it mounts (header voice button). */
  autoStart?: boolean;
  onClose?: () => void;
}) {
  const router = useRouter();
  const [active, setActive] = useState(false);
  const [state, setState] = useState<OrbState>("idle");
  const [caption, setCaption] = useState("");
  const [transcript, setTranscript] = useState("");
  const [typed, setTyped] = useState("");
  const [voiceMode, setVoiceMode] = useState(true);

  const messagesRef = useRef<Turn[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const stoppedRef = useRef(false);
  const voiceModeRef = useRef(true);
  // One recognition session per tap (continuous); turns are carved out of it.
  const listeningRef = useRef(false);
  const turnStartRef = useRef(0); // result index where the current turn begins
  const resultsLenRef = useRef(0);
  const endTurnRef = useRef<() => void>(() => {});
  const silenceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const maxTurnRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastHeardRef = useRef("");

  useEffect(() => {
    return () => {
      stoppedRef.current = true;
      recognitionRef.current?.abort();
      releaseMic();
      if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    };
  }, []);

  function stopSession() {
    stoppedRef.current = true;
    listeningRef.current = false;
    clearTimeout(silenceRef.current);
    clearTimeout(maxTurnRef.current);
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    releaseMic();
  }

  function routeToSearch(query: string, category?: string | null) {
    const q = query.trim();
    stopSession();
    window.speechSynthesis?.cancel();
    if (!q) {
      setActive(false);
      return;
    }
    pushRecentSearch(q);
    logExperimentEvent(variant, "convert").catch(() => {});
    const params = new URLSearchParams({ q });
    if (category) params.set("category", category);
    // Everything they said, so a 12h request (if there's no match) starts with their words.
    const said = messagesRef.current
      .filter((m) => m.role === "user")
      .map((m) => m.content)
      .join(" ")
      .trim();
    if (said && said.toLowerCase() !== q.toLowerCase()) params.set("ctx", said.slice(0, 800));
    try {
      if (said) sessionStorage.setItem("rap_ctx", said.slice(0, 1500));
    } catch {
      /* storage blocked */
    }
    router.push(`/search?${params.toString()}`);
    onClose?.();
  }

  function runNavigate(path: string, say: string) {
    stopSession();
    window.speechSynthesis?.cancel();
    setState("idle");
    if (say) setCaption(say);
    logExperimentEvent(variant, "convert").catch(() => {});
    if (path.startsWith("scroll:")) {
      const h = window.innerHeight * 0.8;
      const how = path.slice(7);
      if (how === "top") window.scrollTo({ top: 0, behavior: "smooth" });
      else if (how === "bottom") window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
      else window.scrollBy({ top: how === "up" ? -h : h, behavior: "smooth" });
    } else if (path === "back") {
      router.back();
    } else if (path === "/auth/signout") {
      window.location.href = path; // route handler, not a page
    } else {
      router.push(path);
    }
    setActive(false);
    onClose?.();
  }

  /** Open the mic once and keep one continuous recognition running while voice mode is on. */
  function openSession() {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      setVoiceMode(false);
      voiceModeRef.current = false;
      setState("idle");
      return;
    }
    // One shared mic stream for the whole session (no repeat prompts). Not awaited:
    // recognition must start inside the tap so mobile browsers allow it.
    void getMicStream();

    const recognition = new Ctor();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognitionRef.current = recognition;

    recognition.onresult = (e) => {
      resultsLenRef.current = e.results.length;
      // While thinking/speaking, ignore audio (incl. our own voice) and move the turn start.
      if (!listeningRef.current) {
        turnStartRef.current = e.results.length;
        return;
      }
      let finals = "";
      let interim = "";
      for (let i = turnStartRef.current; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finals += r[0].transcript;
        else interim += r[0].transcript;
      }
      const heard = `${finals} ${interim}`.trim();
      if (!heard) return;
      endTurnRef.current = () => {
        clearTimeout(silenceRef.current);
        clearTimeout(maxTurnRef.current);
        lastHeardRef.current = "";

        if (!listeningRef.current) return;
        listeningRef.current = false;
        turnStartRef.current = resultsLenRef.current;
        const text = heard.trim();
        if (text) void handleUtterance(text);
        else setState("idle");
      };
      // Only new words reset the pause timer: Safari repeats identical results while you're silent,
      // which used to keep the turn open forever.
      if (heard === lastHeardRef.current) return;
      if (!lastHeardRef.current) {
        clearTimeout(maxTurnRef.current);
        maxTurnRef.current = setTimeout(() => endTurnRef.current(), MAX_TURN_MS);
      }
      lastHeardRef.current = heard;
      setCaption("");
      setTranscript(heard);
      clearTimeout(silenceRef.current);
      silenceRef.current = setTimeout(() => endTurnRef.current(), SILENCE_MS);
    };
    let restarts = 0;
    recognition.onerror = (e) => {
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
        // Mic blocked: fall back to typing instead of looping.
        stoppedRef.current = true;
        setVoiceMode(false);
        voiceModeRef.current = false;
        setState("idle");
      }
    };
    recognition.onend = () => {
      if (++restarts > 20) return; // safety net against a restart loop
      // Browsers end long sessions on their own; quietly restart (permission is already granted).
      if (stoppedRef.current) return;
      turnStartRef.current = 0;
      resultsLenRef.current = 0;
      try {
        recognition.start();
      } catch {
        /* already starting */
      }
    };
    try {
      recognition.start();
    } catch {
      /* ignore */
    }
    startListening();
  }

  /** Begin a new listening turn on the running session. */
  function startListening() {
    if (!recognitionRef.current) {
      openSession();
      return;
    }
    turnStartRef.current = resultsLenRef.current;
    lastHeardRef.current = "";
    listeningRef.current = true;
    setState("listening");
    setTranscript("");
    // If the browser never hears anything (blocked mic, unsupported in-app browser),
    // don't leave them staring at "Listening…": offer typing instead.
    clearTimeout(maxTurnRef.current);
    maxTurnRef.current = setTimeout(() => {
      if (listeningRef.current && !lastHeardRef.current) {
        setCaption("Didn't catch that. Type it instead?");
        setVoiceMode(false);
        voiceModeRef.current = false;
        listeningRef.current = false;
        setState("idle");
      }
    }, 12000);
  }

  /** "I'm done talking" — end the turn now instead of waiting out the silence window. */
  function finishTurn() {
    endTurnRef.current();
  }

  function speak(text: string, onDone: () => void) {
    setState("speaking");
    setCaption(text);
    const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
    if (!synth) {
      onDone();
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.onend = () => {
      if (!stoppedRef.current) onDone();
    };
    utter.onerror = () => {
      if (!stoppedRef.current) onDone();
    };
    synth.cancel();
    synth.speak(utter);
  }

  async function handleUtterance(text: string) {
    listeningRef.current = false;
    const quick = quickRoute(text);
    if (quick) {
      setTranscript(text);
      runNavigate(quick.path, quick.say);
      return;
    }
    messagesRef.current = [...messagesRef.current, { role: "user", content: text }];
    setTranscript(text);
    setState("thinking");
    setCaption("");
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: messagesRef.current, path: window.location.pathname + window.location.search }),
      });
      const data = await res.json();
      if (stoppedRef.current) return;

      if (data.type === "fallback") {
        routeToSearch(text);
        return;
      }
      if (data.type === "search") {
        routeToSearch(data.query, data.category);
        return;
      }
      if (data.type === "navigate") {
        runNavigate(String(data.path || "/"), String(data.say || ""));
        return;
      }
      const reply = String(data.text || "");
      messagesRef.current = [
        ...messagesRef.current,
        { role: "assistant", content: reply },
      ];
      speak(reply, () => {
        if (voiceModeRef.current) startListening();
        else setState("idle");
      });
    } catch {
      routeToSearch(text);
    }
  }

  function activate() {
    stoppedRef.current = false;
    messagesRef.current = [];
    setActive(true);
    setCaption("");
    setTranscript("");
    const hasVoice = Boolean(getRecognitionCtor());
    setVoiceMode(hasVoice);
    voiceModeRef.current = hasVoice;
    // Listen right away; the greeting is shown, not spoken, so there's no wait.
    setCaption("How can I help?");
    recognitionRef.current = null;
    if (hasVoice) openSession();
    else setState("idle");
  }

  const activateRef = useRef(activate);
  useEffect(() => {
    activateRef.current = activate;
  });
  useEffect(() => {
    if (autoStart) activateRef.current();
  }, [autoStart]);

  function close() {
    stopSession();
    window.speechSynthesis?.cancel();
    setActive(false);
    setState("idle");
    setCaption("");
    setTranscript("");
    onClose?.();
  }

  function onTypedSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = typed.trim();
    if (!text) return;
    setTyped("");
    void handleUtterance(text);
  }

  const listening = state === "listening";
  const speaking = state === "speaking";
  const thinking = state === "thinking";
  const energized = listening || speaking;

  return (
    <div className="flex flex-col items-center gap-4">
      {/* Orb */}
      <button
        type="button"
        onClick={active ? close : activate}
        aria-label={active ? "Stop voice assistant" : "Start voice assistant"}
        className="group relative flex aspect-square items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        style={{ width: "min(94vw, 58vh, 560px)" }}
      >
        {energized ? (
          <>
            <span className="absolute size-[84%] rounded-full bg-primary/30 orb-ring" />
            <span
              className="absolute size-[84%] rounded-full bg-primary/20 orb-ring"
              style={{ animationDelay: "0.6s" }}
            />
          </>
        ) : null}

        <span
          className={`relative size-[84%] transition-transform ${
            energized ? "orb-alive-fast" : "orb-alive"
          }`}
        >
          {/* Transparent cosmic-sphere floating freely; drop-shadow hugs the sphere's shape (no box/circle) */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/orb-tight.png"
            alt=""
            className={`size-full object-contain transition-opacity ${
              thinking ? "opacity-70" : "opacity-100"
            }`}
            style={{
              filter: `drop-shadow(0 0 ${energized ? 34 : 24}px rgba(56,189,248,${
                energized ? 0.6 : 0.42
              }))`,
            }}
          />
          {/* Floating "Talk" cue: see-through, drifts up and down over the orb at rest */}
          {!active ? (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="talk-float flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-2 text-lg font-medium tracking-wide text-white/85 shadow-lg backdrop-blur-sm sm:text-xl">
                <Mic className="size-5" /> Talk
              </span>
            </span>
          ) : thinking ? (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-white/80">
              <Mic className="size-12 animate-pulse drop-shadow" />
            </span>
          ) : null}
        </span>
      </button>

      {!active ? <RotatingPrompt /> : null}

      {active ? (
        <div className="flex w-full max-w-md flex-col items-center gap-3">
          {listening ? <VoiceMeter active={listening} /> : null}
          {listening && transcript ? (
            <button
              type="button"
              onClick={finishTurn}
              className="flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground"
            >
              <Send className="size-3.5" /> Done
            </button>
          ) : null}
          <p className="min-h-5 text-center text-sm">
            {thinking ? (
              <span className="text-muted-foreground">Thinking&hellip;</span>
            ) : caption ? (
              <span className="font-medium text-primary">{caption}</span>
            ) : transcript ? (
              <span className="text-muted-foreground">&ldquo;{transcript}&rdquo;</span>
            ) : listening ? (
              <span className="text-muted-foreground">Listening&hellip;</span>
            ) : null}
          </p>

          {!voiceMode ? (
            <form onSubmit={onTypedSubmit} className="flex w-full gap-2">
              <input
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="Tell me what you need..."
                className="h-11 flex-1 rounded-xl border border-border bg-input px-4 text-sm outline-none focus:ring-2 focus:ring-primary"
              />
              <button
                type="submit"
                aria-label="Send"
                className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground"
              >
                <Send className="size-4" />
              </button>
            </form>
          ) : null}

          <button
            type="button"
            onClick={close}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" /> Close
          </button>
        </div>
      ) : null}
    </div>
  );
}
