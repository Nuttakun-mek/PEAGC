import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, CircleX } from "lucide-react";

import { ClubCrest } from "@/components/brand";
import { MemberAvatar } from "@/components/member-avatar";
import { formatThaiDate, formatThaiDateTime } from "@/lib/display";
import { statusReasonLabels } from "@/app/admin/members/member-rows";
import { CARD_TOKEN, type MemberCardCheck, cardStateLabel } from "@/lib/membership/member-card";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { robots: { follow: false, index: false }, title: "ตรวจบัตรสมาชิก" };

type PageProps = { params: Promise<{ token: string }> };

/**
 * What a scanned member card shows: valid or not, right now. Open without a login (a golf course
 * desk), which sees the short name, photo and number; club staff signed in also see the full name,
 * the member type and why a card is not valid.
 */
export default async function CardCheckPage({ params }: PageProps) {
  const { token } = await params;
  let card: MemberCardCheck | null = null;
  let failed = false;
  if (CARD_TOKEN.test(token)) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("member_card_check", { card_token: token });
    if (error) {
      logDbError("member_card.check_public", error);
      failed = true;
    }
    card = (data as MemberCardCheck | null) ?? null;
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10 text-ink">
      <section className="w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-white shadow-card">
        {card ? (
          <>
            <div className={`flex items-center gap-3 px-5 py-4 text-white ${card.valid ? "bg-success" : "bg-danger"}`} data-card-valid={card.valid ? "1" : "0"}>
              {card.valid ? <CircleCheck aria-hidden="true" className="size-8 shrink-0" /> : <CircleX aria-hidden="true" className="size-8 shrink-0" />}
              <div>
                <p className="text-xl font-semibold">{card.valid ? "สมาชิกใช้งานได้" : "บัตรใช้ไม่ได้"}</p>
                {card.valid ? null : <p className="text-sm text-white/90">สถานะ: {cardStateLabel(card.state)}</p>}
              </div>
            </div>
            <div className="grid justify-items-center gap-2 px-5 py-5 text-center">
              <MemberAvatar avatarUrl={card.avatar_url} displayName={card.full_name ?? card.short_name} seed={card.member_code ?? card.short_name} size="large" />
              <p className="text-xl font-semibold">{card.full_name ?? card.short_name}</p>
              <p className="text-2xl font-bold tabular-nums tracking-wide text-brand-600">{card.member_code}</p>
              {card.type_name ? <p className="text-sm text-ink-muted">{card.type_name}</p> : null}
              <p className="text-sm text-ink-muted">{card.expires_at ? `ใช้ได้ถึง ${formatThaiDate(card.expires_at)}` : "ไม่มีวันหมดอายุ"}</p>
              {card.staff && !card.valid && card.status_reason ? (
                <p className="text-sm text-danger">เหตุผล: {statusReasonLabels[card.status_reason] ?? card.status_reason}</p>
              ) : null}
              {card.staff && card.member_id ? (
                <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-600 hover:underline" href={`/admin/members/${card.member_id}`}>
                  เปิดข้อมูลสมาชิก
                </Link>
              ) : null}
            </div>
            <div className="flex items-center gap-2 border-t border-line bg-canvas px-5 py-3">
              <ClubCrest size={28} />
              <p className="min-w-0 text-xs text-ink-muted">
                {card.club_name} · ตรวจเมื่อ {formatThaiDateTime(card.checked_at)}
              </p>
            </div>
          </>
        ) : (
          <div className="grid justify-items-center gap-3 px-5 py-8 text-center">
            <ClubCrest size={52} />
            <p className="text-xl font-semibold text-ink">{failed ? "ตรวจบัตรไม่สำเร็จ" : "ไม่พบบัตรนี้"}</p>
            <p className="text-sm text-ink-muted">{failed ? "ลองสแกนใหม่อีกครั้ง" : "QR อาจถูกเปลี่ยนแล้ว ขอให้สมาชิกเปิดบัตรล่าสุดในแอป"}</p>
          </div>
        )}
      </section>
    </main>
  );
}
