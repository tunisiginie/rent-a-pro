"use client";

// One microphone stream per page, shared by speech recognition sessions and the
// voice meter. Opening the mic once (instead of every listening turn) is what
// stops the browser from asking for permission again and again.
let micPromise: Promise<MediaStream | null> | null = null;

export function getMicStream(): Promise<MediaStream | null> {
  if (micPromise) return micPromise;
  const md = typeof navigator !== "undefined" ? navigator.mediaDevices : null;
  if (!md?.getUserMedia) return Promise.resolve(null);
  micPromise = md.getUserMedia({ audio: true }).catch(() => {
    micPromise = null;
    return null;
  });
  return micPromise;
}

/** Stop the shared stream (when voice mode closes) so the mic indicator goes off. */
export function releaseMic() {
  const p = micPromise;
  micPromise = null;
  void p?.then((s) => s?.getTracks().forEach((t) => t.stop()));
}
