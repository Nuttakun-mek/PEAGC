"use server";

import { parseSubscription } from "@/lib/push/payload";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { error: "failed" | "invalid" | "signed-out"; ok: false };

/** "เปิดแจ้งเตือนบนเครื่องนี้": keep this browser's push address for the signed-in member. */
export async function savePushSubscription(subscription: unknown, device: string): Promise<Result> {
  const parsed = parseSubscription(subscription);
  if (!parsed) return { error: "invalid", ok: false };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "signed-out", ok: false };
  const { error } = await supabase.rpc("save_push_subscription", { p_auth: parsed.auth, p_device: device.slice(0, 120), p_endpoint: parsed.endpoint, p_p256dh: parsed.p256dh });
  if (error) {
    logDbError("push.save", error);
    return { error: "failed", ok: false };
  }
  return { ok: true };
}

/** "ปิดแจ้งเตือนบนเครื่องนี้". */
export async function removePushSubscription(endpoint: string): Promise<Result> {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return { error: "invalid", ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_push_subscription", { p_endpoint: endpoint });
  if (error) {
    logDbError("push.remove", error);
    return { error: "failed", ok: false };
  }
  return { ok: true };
}

/** Is this browser's address saved for the signed-in member? (the button's state after a reload) */
export async function pushSubscriptionSaved(endpoint: string): Promise<boolean> {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("has_push_subscription", { p_endpoint: endpoint });
  if (error) return false;
  return data === true;
}
