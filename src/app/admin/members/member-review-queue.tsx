import Link from "next/link";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

import { type MemberRow, memberKindLabel } from "@/app/admin/members/member-rows";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatPhone, formatThaiDateTime, phoneHref } from "@/lib/display";
import { appIcons } from "@/lib/icons";

const CoachIcon = appIcons.coach;
const EditIcon = appIcons.edit;

/** id of the queue section: "ตรวจ" in a row and the answer after approving scroll here. */
export const REVIEW_QUEUE_ID = "review-queue";

/**
 * "รอตรวจ N คน": the applicants are reviewed one at a time here instead of a card under every
 * waiting row. Closed it is one line with "เริ่มตรวจ"; open it shows the current applicant's card,
 * steps to the one before and after, and after approving the page comes back on the next one.
 */
export function MemberReviewQueue({
  card,
  closeHref,
  current,
  detailHref,
  editHref,
  nextHref,
  position,
  prevHref,
  startHref,
  total,
}: {
  /** the review card of `current` */
  card: React.ReactNode;
  closeHref: string;
  /** the applicant on screen; null = the queue is closed */
  current: MemberRow | null;
  detailHref: string | null;
  editHref: string | null;
  nextHref: string | null;
  /** 1-based place of `current` in the queue */
  position: number;
  prevHref: string | null;
  startHref: string;
  total: number;
}) {
  const telHref = current ? phoneHref(current.phone) : null;
  const step = `${buttonClass("secondary", "sm")} max-md:h-11`;

  return (
    <section
      aria-labelledby="review-queue-title"
      className={`mt-6 scroll-mt-24 rounded-xl border bg-white shadow-card ${current ? "border-warning/40" : "border-warning/25"}`}
      id={REVIEW_QUEUE_ID}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning-bg text-warning">
            <CoachIcon className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-h3 font-semibold text-ink" id="review-queue-title">
              รอตรวจ <span className="tabular-nums">{total.toLocaleString("th-TH")}</span> คน
            </h2>
            <p className="text-sm text-ink-subtle">
              {current ? (
                <>
                  คนที่ <span className="tabular-nums">{position}</span> จาก <span className="tabular-nums">{total}</span> · อนุมัติแล้วระบบเปิดคนถัดไปให้
                </>
              ) : (
                "ตรวจทีละคน หรือติ๊กหลายคนในรายชื่อแล้วกด “อนุมัติที่เลือก”"
              )}
            </p>
          </div>
        </div>
        {current ? (
          <nav aria-label="เลื่อนผู้สมัคร" className="flex items-center gap-2">
            {prevHref ? (
              <Link aria-label="คนก่อนหน้า" className={step} href={prevHref}>
                <ChevronLeft className="size-4" aria-hidden="true" />
                <span className="max-sm:sr-only">ก่อนหน้า</span>
              </Link>
            ) : null}
            {nextHref ? (
              <Link aria-label="ข้ามไปคนถัดไป" className={step} href={nextHref}>
                <span className="max-sm:sr-only">ข้าม</span>
                <ChevronRight className="size-4" aria-hidden="true" />
              </Link>
            ) : null}
            <Link aria-label="ปิดการตรวจ" className={`${buttonClass("ghost", "sm")} max-md:h-11`} href={closeHref}>
              <X className="size-4" aria-hidden="true" />
              <span className="max-sm:sr-only">ปิด</span>
            </Link>
          </nav>
        ) : (
          <Link className={`${buttonClass("primary", "sm")} max-md:h-11 max-sm:w-full`} href={startHref}>
            เริ่มตรวจ
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </div>

      {current ? (
        <div className="border-t border-line px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {detailHref ? (
                  <Link className="text-h3 font-semibold text-ink hover:text-brand-600 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center" href={detailHref}>
                    {current.full_name}
                  </Link>
                ) : (
                  <span className="text-h3 font-semibold text-ink">{current.full_name}</span>
                )}
                {current.nickname ? <span className="text-sm text-ink-subtle">({current.nickname})</span> : null}
                <StatusBadge tone="neutral">{memberKindLabel(current)}</StatusBadge>
              </p>
              <p className="text-sm text-ink-muted">
                {[
                  current.created_at ? `สมัคร ${formatThaiDateTime(current.created_at)}` : null,
                  current.email,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                {telHref ? (
                  <>
                    {" · "}
                    <a className="font-medium tabular-nums text-brand-600 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center" href={telHref}>
                      {formatPhone(current.phone)}
                    </a>
                  </>
                ) : null}
              </p>
            </div>
            {editHref ? (
              <Link className={`${buttonClass("ghost", "sm")} max-md:h-11`} href={editHref}>
                <EditIcon className="size-4" aria-hidden="true" />
                แก้ข้อมูลก่อนอนุมัติ
              </Link>
            ) : null}
          </div>
          {card}
        </div>
      ) : null}
    </section>
  );
}
