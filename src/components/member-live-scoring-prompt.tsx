import Link from "next/link";

import { buttonClass } from "@/components/ui/styles";
import { cardsToType } from "@/lib/scoring/group-card";
import { loadMemberRule } from "@/lib/scoring/group-load";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

/**
 * Top of the member page on competition day: the way to the group's scores when the member's group
 * may keep score now, in the words of who types them. Renders nothing otherwise (no group, switch
 * off, other days).
 */
export async function MemberLiveScoringPrompt() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_live_scoring");
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("member.live_prompt", error);
    return null;
  }
  const rows = (data ?? []) as { event_id: string; event_registration_id: string; is_me: boolean }[];
  if (!rows.length) return null;
  // The first event, as on the score page itself.
  const group = rows.filter((row) => row.event_id === rows[0].event_id);
  const me = group.find((row) => row.is_me)?.event_registration_id ?? "";
  const { rule, scorerName } = await loadMemberRule(group.map((row) => row.event_registration_id));
  const { action, text, title } = {
    all: {
      action: "กรอกสกอร์ก๊วน",
      text: rule.scorer ? "คุณเป็นคนจดให้ทั้งก๊วน กรอกทีละหลุมจากโทรศัพท์" : "กรอกทีละหลุมจากโทรศัพท์ ดูสกอร์ของเพื่อนร่วมก๊วนได้ตลอดรอบ",
      title: "วันนี้มีแข่ง กรอกสกอร์ก๊วนได้แล้ว",
    },
    none: { action: "ดูสกอร์ก๊วน", text: `${scorerName} จดให้ก๊วนนี้ คุณดูสกอร์ได้ตลอดรอบ`, title: "วันนี้มีแข่ง ดูสกอร์ก๊วนได้แล้ว" },
    own: { action: "กรอกสกอร์ของคุณ", text: "ต่างคนต่างกรอกการ์ดของตัวเอง ดูสกอร์ของเพื่อนร่วมก๊วนได้ตลอดรอบ", title: "วันนี้มีแข่ง กรอกสกอร์ของคุณได้แล้ว" },
  }[cardsToType(rule, me)];
  return (
    <section
      aria-label="สกอร์ก๊วนวันนี้"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-600 bg-brand-50 px-4 py-3"
      data-live-prompt
    >
      <div className="min-w-0">
        <p className="text-h3 font-semibold text-ink">{title}</p>
        <p className="text-sm text-ink-muted">{text}</p>
      </div>
      <Link className={buttonClass("primary", "md")} href="/member/scoring">
        {action}
      </Link>
    </section>
  );
}
