"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { VoiceOrb } from "@/components/voice-orb";

/** The sphere logo in the header. Tap it from any page to open voice mode. */
export function HeaderVoice() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Talk to Rent a Pro"
        className="relative size-8 shrink-0 rounded-full transition-transform active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/orb-sm.png"
          alt=""
          className="size-full object-contain"
          style={{ filter: "drop-shadow(0 0 6px rgba(56,189,248,0.45))" }}
        />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Voice mode"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background/95 px-4 backdrop-blur"
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close voice mode"
            className="absolute top-4 right-4 flex size-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
          >
            <X className="size-5" />
          </button>
          <VoiceOrb variant="header" autoStart onClose={() => setOpen(false)} />
        </div>
      ) : null}
    </>
  );
}
