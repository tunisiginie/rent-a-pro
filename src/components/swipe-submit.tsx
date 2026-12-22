"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { ChevronUp, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const THRESHOLD = 56; // px of upward drag that counts as a swipe

/**
 * Robinhood-style "swipe up to send". On a phone you drag the pill up to submit,
 * a deliberate step before reaching out to a pro. A mouse click or the keyboard
 * (Enter / Space) submits straight away, so it never blocks anyone.
 */
export function SwipeSubmit({
  label,
  pendingLabel = "Sending…",
  pending = false,
  className,
}: {
  label: string;
  pendingLabel?: string;
  pending?: boolean;
  className?: string;
}) {
  const status = useFormStatus();
  pending = pending || status.pending;
  const btn = useRef<HTMLButtonElement>(null);
  const start = useRef<{ y: number; id: number } | null>(null);
  const [drag, setDrag] = useState(0);
  const [nudge, setNudge] = useState(false);

  const submit = () => {
    const form = btn.current?.form;
    if (!form || pending) return;
    if (!form.reportValidity()) return;
    form.requestSubmit();
  };

  return (
    <div className={cn("relative select-none", className)}>
      <button
        ref={btn}
        type="button"
        disabled={pending}
        aria-label={`${label}. Swipe up, or press Enter`}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse") return;
          start.current = { y: e.clientY, id: e.pointerId };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!start.current || start.current.id !== e.pointerId) return;
          setDrag(Math.max(0, Math.min(THRESHOLD + 16, start.current.y - e.clientY)));
        }}
        onPointerUp={(e) => {
          if (!start.current || e.pointerType === "mouse") return;
          const swiped = start.current.y - e.clientY >= THRESHOLD;
          start.current = null;
          setDrag(0);
          if (swiped) submit();
          else {
            setNudge(true);
            setTimeout(() => setNudge(false), 600);
          }
        }}
        onPointerCancel={() => {
          start.current = null;
          setDrag(0);
        }}
        onClick={(e) => {
          // Touch taps don't submit (that's what the swipe is for); mouse clicks and keys do.
          const pe = e.nativeEvent as PointerEvent;
          if (pe.pointerType === "touch" || pe.pointerType === "pen") return;
          submit();
        }}
        style={{ transform: `translateY(${-drag}px)`, touchAction: "none" }}
        className={cn(
          "group flex h-14 w-full items-center justify-center gap-2 rounded-full bg-primary text-base font-semibold text-primary-foreground",
          "shadow-[0_8px_30px_-8px_rgba(56,189,248,0.55)] transition-[transform,background-color] duration-150",
          "hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 disabled:opacity-70",
          drag === 0 && "duration-300",
          nudge && "motion-safe:animate-bounce",
        )}
      >
        {pending ? (
          <>
            <Loader2 className="size-5 animate-spin" /> {pendingLabel}
          </>
        ) : (
          <>
            <ChevronUp className={cn("size-5 transition-transform", drag >= THRESHOLD && "-translate-y-0.5 scale-125")} />
            {label}
          </>
        )}
      </button>
      <p className="mt-2 text-center text-xs text-muted-foreground" aria-hidden="true">
        <span className="hidden pointer-coarse:inline">Swipe up to send</span>
        <span className="pointer-coarse:hidden">Click or press Enter to send</span>
      </p>
    </div>
  );
}
