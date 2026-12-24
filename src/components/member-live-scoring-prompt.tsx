import Link from "next/link";

import { buttonClass } from "@/components/ui/styles";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

/**
 * Top of the member page on competition day: "กรอกสกอร์ก๊วน" when the member's group may keep
 * score now. Renders nothing otherwise (no group, switch off, other days).
 */
export async function MemberLiveScoringPrompt() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_live_scoring");
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("member.live_prompt", error);
    return null;
  }
  const rows = (data ?? []) as { event_id: string }[];
  if (!rows.length) return null;
  const players = rows.length;
  return (
    <section
      aria-label="กรอกสกอร์ก๊วน"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-600 bg-brand-50 px-4 py-3"
      data-live-prompt
    >
      <div className="min-w-0">
        <p className="text-h3 font-semibold text-ink">วันนี้มีแข่ง กรอกสกอร์ก๊วนได้แล้ว</p>
        <p className="text-sm text-ink-muted">กรอกทีละหลุมให้ทั้งก๊วน ({players} คน) ผลสดขึ้นให้ทุกคนดูทันที</p>
      </div>
      <Link className={buttonClass("primary", "md")} href="/member/scoring">
        กรอกสกอร์ก๊วน
      </Link>
    </section>
  );
}
