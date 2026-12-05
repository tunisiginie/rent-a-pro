"use server";

import { revalidatePath } from "next/cache";
import { getProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

async function assertAdmin() {
  const profile = await getProfile();
  if (!profile?.is_admin) throw new Error("Not authorized.");
}

async function setExpertStatus(expertId: string, status: "approved" | "rejected") {
  await assertAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("expert_profiles")
    .update({ status })
    .eq("id", expertId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function approveExpert(formData: FormData) {
  await setExpertStatus(String(formData.get("expert_id")), "approved");
}

export async function rejectExpert(formData: FormData) {
  await setExpertStatus(String(formData.get("expert_id")), "rejected");
}


/** Admin: pull logos for listings that don't have one yet (also runs in the hourly sweep). */
export async function fetchProLogos() {
  const profile = await getProfile();
  if (!profile?.is_admin) throw new Error("Not authorized.");
  const { backfillLogos } = await import("@/lib/logos");
  await backfillLogos(40, 50_000);
  revalidatePath("/admin");
}

/** Admin: send the next batch of intro emails to listed pros (the sweep continues daily). */
export async function sendProIntros() {
  const profile = await getProfile();
  if (!profile?.is_admin) throw new Error("Not authorized.");
  const { sendIntroBatch } = await import("@/lib/intro");
  await sendIntroBatch();
  revalidatePath("/admin");
}
