import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { isUuid } from "@/lib/lessons/admin";
import { isOwnRegistration } from "@/lib/members/my-events";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * From a member's own list to the page of their entry, where a returned entry is corrected. That
 * page opens with a secret link, so the link is looked up here, after checking whose entry it is,
 * and never stands in a page. Link to this with <a>: a prefetch would run it.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ registrationId: string }> }) {
  const { registrationId } = await params;
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/member");

  const own = isUuid(registrationId)
    ? await (await createClient()).from("event_registrations").select("id, members(user_id)").eq("id", registrationId).maybeSingle()
    : null;
  if (!isOwnRegistration(own?.data, user.id)) return new Response("ไม่พบใบสมัคร", { status: 404 });

  const { data: entry } = await createAdminClient().from("event_entries").select("access_token").eq("registration_id", registrationId).maybeSingle();
  // Signed up with one press: there is no form behind it.
  redirect(entry ? `/apply/entry/${entry.access_token}` : `/member/events/${registrationId}`);
}
