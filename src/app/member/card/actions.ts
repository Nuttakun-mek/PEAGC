"use server";

import { redirectAfterAction as redirect } from "@/lib/navigation";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

/** "เปลี่ยน QR ใหม่": the old QR (a screenshot someone kept) stops working at once. */
export async function renewMemberCard() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/member/card");
  const { data, error } = await supabase.rpc("new_member_card_token");
  if (error) logDbError("member_card.renew", error);
  redirect(`/member/card?status=${error || !data ? "card-renew-failed" : "card-renewed"}`);
}
