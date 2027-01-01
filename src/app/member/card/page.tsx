import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft, RefreshCw } from "lucide-react";

import { CLUB_NAME, ClubCrest } from "@/components/brand";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { MemberAvatar } from "@/components/member-avatar";
import { StatusBanner } from "@/components/status-banner";
import { QrCode } from "@/components/ui/qr-code";
import { buttonClass } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { publicOrigin } from "@/lib/auth/recovery";
import { formatThaiDate } from "@/lib/display";
import { type MemberCardCheck, cardStateLabel, memberCardUrl } from "@/lib/membership/member-card";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

import { renewMemberCard } from "./actions";

type PageProps = { searchParams: Promise<{ bypass?: string; status?: string }> };

const statusMessages: Record<string, { text: string; tone: "error" | "success" }> = {
  "card-renew-failed": { text: "เปลี่ยน QR ไม่สำเร็จ กรุณาลองใหม่", tone: "error" },
  "card-renewed": { text: "เปลี่ยน QR ใหม่แล้ว QR เดิมใช้ไม่ได้อีก", tone: "success" },
};

/**
 * "บัตรสมาชิก": photo, name, number, type, status and a QR that whoever checks the card scans
 * (a golf course desk, club staff) to see whether the membership is valid right now.
 */
export default async function MemberCardPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "member", nextPath: "/member/card", requiredRole: "member", searchParams: params });
  const backHref = access.isBypass ? "/member?bypass=member" : "/member";
  const requestHeaders = await headers();
  const origin = publicOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));

  let card: (MemberCardCheck & { full_name: string; type_name: string | null }) | null = null;
  let token: string | null = null;
  let failed = false;

  if (access.isBypass) {
    token = "0".repeat(64);
    card = {
      avatar_url: null,
      checked_at: new Date().toISOString(),
      club_name: CLUB_NAME,
      expires_at: null,
      full_name: "สมาชิกตัวอย่าง",
      member_code: "PEAGC-0100",
      member_id: null,
      short_name: "สมาชิก ต.",
      staff: false,
      state: "active",
      status_reason: null,
      type_name: "สมาชิกทั่วไป",
      valid: true,
    };
  } else {
    const supabase = await createClient();
    const { data: tokenData, error: tokenError } = await supabase.rpc("my_member_card_token");
    if (tokenError) {
      logDbError("member_card.token", tokenError);
      failed = true;
    }
    token = typeof tokenData === "string" ? tokenData : null;
    if (token) {
      const [{ data: check, error: checkError }, { data: mine }] = await Promise.all([
        supabase.rpc("member_card_check", { card_token: token }),
        supabase.from("members").select("full_name, member_types(name)").eq("user_id", access.userId).is("archived_at", null).maybeSingle(),
      ]);
      if (checkError) {
        logDbError("member_card.check", checkError);
        failed = true;
      } else if (check) {
        const types = mine?.member_types as { name: string | null } | { name: string | null }[] | null | undefined;
        card = {
          ...(check as MemberCardCheck),
          full_name: (mine?.full_name as string | undefined) ?? (check as MemberCardCheck).short_name,
          type_name: (Array.isArray(types) ? types[0]?.name : types?.name) ?? null,
        };
      }
    }
  }

  const status = params.status ? statusMessages[params.status] : null;

  return (
    <main className="min-h-screen bg-canvas px-4 py-5 text-ink sm:py-8">
      <div className="mx-auto grid w-full max-w-md gap-4">
        <Link className="inline-flex h-11 w-fit items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline sm:h-9" href={backHref}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          หน้าสมาชิก
        </Link>
        <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">บัตรสมาชิก</h1>
        {status ? (
          <StatusBanner floating tone={status.tone}>
            {status.text}
          </StatusBanner>
        ) : null}
        {access.isBypass ? <StatusBanner tone="warning">โหมดตัวอย่าง: บัตรนี้ไม่ใช่ของจริง</StatusBanner> : null}

        {card && token ? (
          <>
            <section aria-label="บัตรสมาชิก" className="overflow-hidden rounded-2xl bg-brand-600 text-white shadow-card" data-card-state={card.state}>
              <div className="flex items-center gap-3 px-5 pt-5">
                <span className="rounded-full bg-white p-1">
                  <ClubCrest size={40} />
                </span>
                <p className="text-sm font-semibold leading-5">{card.club_name}</p>
              </div>
              <div className="flex items-center gap-4 px-5 py-4">
                <MemberAvatar avatarUrl={card.avatar_url} displayName={card.full_name} seed={card.member_code ?? card.full_name} size="large" />
                <div className="min-w-0">
                  <p className="text-xl font-semibold leading-7">{card.full_name}</p>
                  <p className="text-2xl font-bold tabular-nums tracking-wide">{card.member_code}</p>
                  {card.type_name ? <p className="text-sm text-white/80">{card.type_name}</p> : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/20 px-5 py-3 text-sm">
                <span className={`rounded-full px-3 py-1 font-semibold ${card.valid ? "bg-white text-success" : "bg-white text-danger"}`}>{card.valid ? "ใช้งานได้" : cardStateLabel(card.state)}</span>
                <span className="text-white/90">{card.expires_at ? `ใช้ได้ถึง ${formatThaiDate(card.expires_at)}` : "ไม่มีวันหมดอายุ"}</span>
              </div>
              <div className="grid justify-items-center gap-2 bg-white px-5 py-5 text-center text-ink">
                <QrCode label={`QR บัตรสมาชิก ${card.member_code ?? ""}`} size={220} value={memberCardUrl(origin, token)} />
                <p className="text-sm text-ink-muted">ให้เจ้าหน้าที่สแกนเพื่อตรวจสถานะสมาชิก</p>
              </div>
            </section>
            {card.valid ? null : (
              <StatusBanner tone="warning">
                บัตรยังแสดงได้ แต่ผู้สแกนจะเห็นว่า &quot;{cardStateLabel(card.state)}&quot; ดูวิธีต่ออายุหรือสอบถามที่{" "}
                <Link className="font-semibold underline" href="/member/membership">
                  สมาชิกภาพ
                </Link>
              </StatusBanner>
            )}
            <form action={renewMemberCard} className="grid gap-1">
              <ConfirmSubmitButton
                className={`${buttonClass("secondary")} w-full`}
                confirmLabel="เปลี่ยน QR"
                disabled={access.isBypass}
                message="QR เดิม (รวมภาพหน้าจอที่เคยส่งให้ใคร) จะใช้ไม่ได้ทันที"
                title="เปลี่ยน QR ใหม่?"
                tone="primary"
              >
                <RefreshCw aria-hidden="true" className="size-4" />
                เปลี่ยน QR ใหม่
              </ConfirmSubmitButton>
              <p className="text-center text-xs text-ink-subtle">ใช้เมื่อสงสัยว่ามีคนอื่นได้ภาพบัตรของคุณไป</p>
            </form>
          </>
        ) : failed ? (
          <StatusBanner tone="error">โหลดบัตรสมาชิกไม่สำเร็จ กรุณาลองใหม่</StatusBanner>
        ) : (
          <StatusBanner tone="info">บัตรสมาชิกจะใช้ได้เมื่อเจ้าหน้าที่อนุมัติและออกเลขสมาชิกแล้ว</StatusBanner>
        )}
      </div>
    </main>
  );
}
