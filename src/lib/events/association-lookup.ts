import "server-only";

import { hh69Server } from "@/lib/hh69/db";
import { createAdminClient } from "@/lib/supabase/admin";

export type AssociationLookup = { label: string; url: string };

export const ASSOCIATION_LOOKUP_LABEL = "ค้นหาหมายเลขสมาชิกสมาคมสโมสร";

/**
 * The link to offer for a new event: the one the club used last, on an event or else on the course
 * sign-up, so nobody has to find it again. Reads two settings only, no personal data.
 */
export async function defaultAssociationLookup(clubId: string): Promise<AssociationLookup | null> {
  const [event, cohort] = await Promise.all([
    createAdminClient()
      .from("events")
      .select("association_lookup_url, association_lookup_label")
      .eq("club_id", clubId)
      .not("association_lookup_url", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    hh69Server()
      .from("cohorts")
      .select("member_lookup_url, member_lookup_label")
      .eq("club_id", clubId)
      .not("member_lookup_url", "is", null)
      .order("is_test")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const url = event.data?.association_lookup_url ?? cohort.data?.member_lookup_url;
  if (!url) return null;
  return { label: event.data?.association_lookup_label ?? cohort.data?.member_lookup_label ?? ASSOCIATION_LOOKUP_LABEL, url };
}
