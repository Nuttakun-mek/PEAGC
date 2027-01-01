import Link from "next/link";
import { Trophy } from "lucide-react";

import { loadMeritSettings } from "@/lib/scoring/merit-load";
import { createClient } from "@/lib/supabase/server";

/** "อันดับสะสมประจำปี" link in the member's scores section, once staff open the standings. */
export async function MemberMeritLink({ clubId }: { clubId: string }) {
  const supabase = await createClient();
  const settings = await loadMeritSettings(supabase, clubId);
  if (!settings.membersVisible) return null;
  return (
    <Link
      className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-line px-4 py-3 hover:border-brand-600"
      data-merit-link
      href="/member/merit"
    >
      <span className="flex items-center gap-2 font-semibold text-ink">
        <Trophy className="size-5 text-gold-500" aria-hidden="true" />
        อันดับสะสมประจำปี
      </span>
      <span className="text-sm font-medium text-brand-600">ดูอันดับ</span>
    </Link>
  );
}
