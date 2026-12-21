"use client";

import { UserCheck } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { buttonClass } from "@/components/ui/styles";
import type { Hh69ApplicantDraft } from "@/lib/hh69/validation";

const noStore = () => () => undefined;

/** A Supabase sign-in cookie on this device. Only decides whether to offer the button; the server checks. */
function hasSessionCookie() {
  return /(?:^|;\s*)sb-[^=;]*-auth-token(?:\.\d+)?=/.test(document.cookie);
}

/**
 * "ใช้ข้อมูลสมาชิกของฉัน": offered only where someone is signed in, and reads only when pressed, so the
 * opening rush of visitors costs the server nothing. A plain GET, not a server action: POST /enroll/* waits
 * for the bot check (src/instrumentation-client.ts), which reading one's own data does not need.
 */
export function Hh69MemberPrefill({ onFill }: { onFill: (values: Partial<Hh69ApplicantDraft>) => void }) {
  const signedIn = useSyncExternalStore(noStore, hasSessionCookie, () => false);
  const [state, setState] = useState<"done" | "idle" | "loading" | "none">("idle");
  if (!signedIn) return null;

  async function fill() {
    setState("loading");
    const values = await fetch("/api/member/applicant-data", { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<Partial<Hh69ApplicantDraft> | null>) : null))
      .catch(() => null);
    if (values) onFill(values);
    setState(values ? "done" : "none");
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-canvas px-4 py-3">
      <button className={buttonClass("secondary", "md")} disabled={state === "loading"} onClick={fill} type="button">
        <UserCheck aria-hidden="true" className="size-4" />
        {state === "loading" ? "กำลังดึงข้อมูล..." : "ใช้ข้อมูลสมาชิกของฉัน"}
      </button>
      <p className="text-sm text-ink-muted" role="status">
        {state === "done" ? "กรอกให้แล้ว ตรวจความถูกต้องก่อนกดถัดไป" : state === "none" ? "ไม่พบข้อมูลสมาชิกของบัญชีนี้ กรอกเองด้านล่างได้เลย" : "เป็นสมาชิกอยู่แล้ว ไม่ต้องกรอกใหม่"}
      </p>
    </div>
  );
}
