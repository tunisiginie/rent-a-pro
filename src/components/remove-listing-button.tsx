"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { requestListingRemoval } from "@/lib/actions/lead";

/**
 * "Is this your business and you want it gone?" Visitors can't delete listings;
 * this sends a removal request the operator reviews.
 */
export function RemoveListingButton({ directoryExpertId }: { directoryExpertId: string }) {
  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  if (sent) return <span className="text-xs text-muted-foreground">Request sent. We&rsquo;ll review it.</span>;

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-muted-foreground underline-offset-2 hover:underline"
      >
        Request removal
      </button>
    );

  return (
    <form
      className="flex w-full items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.set("directory_expert_id", directoryExpertId);
        fd.set("contact", contact);
        startTransition(async () => {
          try {
            await requestListingRemoval(fd);
            setSent(true);
            toast.success("Request sent. We'll review it.");
          } catch {
            toast.error("Couldn't send that. Try again.");
          }
        });
      }}
    >
      <input
        value={contact}
        onChange={(e) => setContact(e.target.value)}
        placeholder="Your business email"
        className="h-8 flex-1 rounded-md border border-input bg-input/30 px-2 text-xs outline-none"
      />
      <button
        type="submit"
        disabled={pending}
        className="h-8 rounded-md bg-secondary px-3 text-xs font-medium"
      >
        {pending ? "Sending…" : "Send request"}
      </button>
    </form>
  );
}
