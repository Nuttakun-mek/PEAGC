"use client";

import { CalendarPlus, Check, Copy, RefreshCw } from "lucide-react";
import { useActionState, useState, useSyncExternalStore } from "react";

import { type CalendarLinkState, newCalendarLink } from "@/app/member/lessons/learner-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { MemberSection } from "@/components/member-section";
import { buttonClass, fieldInputClass } from "@/components/ui/styles";
import { calendarLinks } from "@/lib/hh69/learner-calendar";

const noop = () => () => undefined;

/**
 * "เพิ่มคาบเรียนลงปฏิทินในมือถือ": the member's own secret calendar link. Project classes and booked
 * club rounds show up in the phone's calendar and follow every change; a new link kills the old one.
 */
export function MemberCalendarLink({ demo = false, token: savedToken }: { demo?: boolean; token: string | null }) {
  const [state, action, pending] = useActionState<CalendarLinkState, FormData>(newCalendarLink, { status: "idle" });
  const [copied, setCopied] = useState(false);
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const token = state.status === "done" ? state.token : savedToken;
  const links = token && origin ? calendarLinks(origin, token) : null;

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("คัดลอกลิงก์ปฏิทิน", value);
    }
  }

  return (
    <MemberSection
      className="scroll-mt-4"
      description="คาบเรียนของคุณขึ้นในปฏิทินของโทรศัพท์เอง ย้ายหรือยกเลิกคาบ ปฏิทินก็เปลี่ยนตาม"
      icon={CalendarPlus}
      id="calendar-link"
      title="เพิ่มคาบเรียนลงปฏิทินในมือถือ"
    >
      {!token ? (
        <form action={action} className="grid gap-2">
          <button className={`${buttonClass("primary", "lg")} w-full sm:w-fit`} disabled={demo || pending} type="submit">
            <CalendarPlus aria-hidden="true" className="size-4" />
            {pending ? "กำลังสร้างลิงก์…" : "สร้างลิงก์ปฏิทิน"}
          </button>
        </form>
      ) : (
        <div className="grid gap-3">
          {state.status === "done" ? (
            <p className="rounded-lg bg-success-bg px-3 py-2 text-sm font-medium text-success" role="status">
              สร้างลิงก์ใหม่แล้ว ลิงก์เดิมใช้ไม่ได้แล้ว เพิ่มลงปฏิทินอีกครั้งด้วยลิงก์นี้
            </p>
          ) : null}
          {links ? (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <a className={buttonClass("primary", "lg")} href={links.webcal}>
                  <CalendarPlus aria-hidden="true" className="size-4" />
                  เพิ่มลงปฏิทิน iPhone
                </a>
                <a className={buttonClass("secondary", "lg")} href={links.google} rel="noopener noreferrer" target="_blank">
                  <CalendarPlus aria-hidden="true" className="size-4" />
                  เพิ่มลง Google ปฏิทิน
                </a>
              </div>
              <label className="grid text-sm text-ink-muted">
                ลิงก์ปฏิทินของคุณ
                <input aria-label="ลิงก์ปฏิทินของคุณ" className={`${fieldInputClass("md")} font-mono text-sm`} onFocus={(event) => event.currentTarget.select()} readOnly value={links.https} />
              </label>
              <button className={`${buttonClass("secondary", "md")} w-full sm:w-fit`} onClick={() => void copy(links.https)} type="button">
                {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
                <span aria-live="polite">{copied ? "คัดลอกแล้ว" : "คัดลอกลิงก์"}</span>
              </button>
            </>
          ) : null}
          <details className="rounded-lg border border-line px-4">
            <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-brand-600">วิธีเพิ่มลงปฏิทิน</summary>
            <div className="grid gap-3 pb-3 text-sm text-ink">
              <div>
                <p className="font-semibold">iPhone / iPad</p>
                <p>กด “เพิ่มลงปฏิทิน iPhone” แล้วกด “สมัครรับ” (Subscribe) ปฏิทินชื่อ “คาบเรียนกอล์ฟ” จะขึ้นในแอปปฏิทิน</p>
              </div>
              <div>
                <p className="font-semibold">Android (Google ปฏิทิน)</p>
                <p>กด “เพิ่มลง Google ปฏิทิน” เปิดด้วย Chrome ที่ใช้บัญชี Google เดียวกับในมือถือ แล้วกด “เพิ่ม” รอสักครู่คาบเรียนจะขึ้นในแอป Google ปฏิทิน (ถ้ายังไม่ขึ้น เปิดการตั้งค่าแอป แล้วเปิด “ซิงค์” ปฏิทินนี้)</p>
              </div>
              <div>
                <p className="font-semibold">Google ปฏิทินบนคอมพิวเตอร์</p>
                <p>กด “คัดลอกลิงก์” เปิด calendar.google.com เลือก “ปฏิทินอื่นๆ” กด + แล้วเลือก “จาก URL” วางลิงก์แล้วกด “เพิ่มปฏิทิน”</p>
              </div>
              <p className="text-ink-muted">ปฏิทินในโทรศัพท์ดึงข้อมูลใหม่เองเป็นระยะ อาจช้ากว่าในหน้านี้ได้หลายชั่วโมง</p>
            </div>
          </details>
          <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">ลิงก์นี้เป็นของคุณคนเดียว ใครมีลิงก์ก็เห็นตารางเรียนของคุณ ถ้าเผลอส่งต่อ กด “สร้างลิงก์ใหม่” ลิงก์เดิมจะใช้ไม่ได้ทันที</p>
          <form action={action}>
            <ConfirmSubmitButton
              className={`${buttonClass("secondary", "md")} w-full sm:w-fit`}
              confirmLabel="สร้างลิงก์ใหม่"
              disabled={demo || pending}
              message="ลิงก์เดิมจะใช้ไม่ได้ทันที ปฏิทินที่เพิ่มด้วยลิงก์เดิมจะไม่อัปเดตอีก ต้องเพิ่มลงปฏิทินใหม่ด้วยลิงก์ใหม่"
              title="สร้างลิงก์ใหม่"
            >
              <RefreshCw aria-hidden="true" className="size-4" />
              {pending ? "กำลังสร้างลิงก์…" : "สร้างลิงก์ใหม่"}
            </ConfirmSubmitButton>
          </form>
        </div>
      )}
    </MemberSection>
  );
}
