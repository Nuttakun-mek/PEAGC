import { ChevronDown, Hash, Trash2 } from "lucide-react";

import { releaseMemberCode, reserveMemberCode } from "@/app/admin/members/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { buttonClass, fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { MEMBER_CODE_INPUT_PATTERN } from "@/lib/membership/member-code";

export type MemberCodeReservation = { created_at: string; id: string; member_code: string; note: string | null };

/** id of the <datalist> the member-number inputs use to suggest reserved numbers. */
export const RESERVED_CODES_LIST_ID = "reserved-member-codes";

/**
 * Reserved member numbers (admin members page). Automatic numbering starts at PEAGC-0100 and
 * skips these; staff use one by typing it into a member's number field, which removes the
 * reservation in the database.
 */
export function MemberCodeReservations({
  available,
  defaultOpen,
  disabled,
  reservations,
}: {
  /** false until migration 20261219090000 is applied (the table does not exist yet). */
  available: boolean;
  defaultOpen: boolean;
  disabled: boolean;
  reservations: MemberCodeReservation[];
}) {
  return (
    <details
      className="group mt-4 scroll-mt-24 rounded-xl border border-line bg-white shadow-card"
      id="member-code-reservations"
      open={defaultOpen}
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <Hash className="size-5 shrink-0 text-brand-600" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">
            เลขสมาชิกที่จองไว้ <span className="tabular-nums text-ink-muted">({reservations.length})</span>
          </span>
          <span className="block text-sm text-ink-muted">
            การออกเลขอัตโนมัติเริ่มที่ PEAGC-0100 และข้ามเลขที่จองไว้ ใช้เลขที่จองกับสมาชิกได้โดยพิมพ์ในช่องเลขสมาชิก
          </span>
        </span>
        <ChevronDown className="size-5 shrink-0 text-ink-subtle transition group-open:rotate-180" aria-hidden="true" />
      </summary>

      <div className="grid gap-4 border-t border-line p-5">
        {available ? null : (
          <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
            ฐานข้อมูลยังไม่ได้อัปเดต (migration 20261219090000) จึงยังจองเลขสมาชิกไม่ได้
          </p>
        )}

        <form action={reserveMemberCode} className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:items-end">
          <label className="block">
            <span className={fieldLabel}>
              เลขสมาชิก<span aria-hidden="true" className="text-danger"> *</span>
            </span>
            <input
              autoComplete="off"
              className={`${fieldInputClass("sm")} uppercase`}
              data-invalid-message="พิมพ์เลขสมาชิก เช่น 9 หรือ PEAGC-0009"
              data-required-message="กรุณากรอกเลขสมาชิกที่ต้องการจอง"
              disabled={disabled || !available}
              name="memberCode"
              pattern={MEMBER_CODE_INPUT_PATTERN}
              placeholder="เช่น 9"
              required
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>หมายเหตุ (ไม่บังคับ)</span>
            <input
              className={fieldInputClass("sm")}
              disabled={disabled || !available}
              maxLength={200}
              name="note"
              placeholder="เช่น สำหรับประธานชมรม"
            />
          </label>
          <button className={buttonClass("primary", "sm")} disabled={disabled || !available} type="submit">
            <Hash className="size-4" aria-hidden="true" />
            จองเลข
          </button>
        </form>
        <p className={`${fieldHint} -mt-2`}>พิมพ์ 9, 0009 หรือ PEAGC-0009 ได้ ระบบจะจัดรูปแบบเป็น PEAGC-0009</p>

        {reservations.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {reservations.map((reservation) => (
              <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5" key={reservation.id}>
                <div className="min-w-0 text-sm">
                  <span className="font-semibold tabular-nums text-ink">{reservation.member_code}</span>
                  {reservation.note ? <span className="ml-2 text-ink-muted">{reservation.note}</span> : null}
                  <span className="ml-2 text-xs text-ink-subtle">จองเมื่อ {formatThaiDateShort(reservation.created_at)}</span>
                </div>
                <form action={releaseMemberCode}>
                  <input name="reservationId" type="hidden" value={reservation.id} />
                  <ConfirmSubmitButton
                    className={buttonClass("ghost", "sm")}
                    confirmLabel="ยกเลิกการจอง"
                    disabled={disabled}
                    message={`ยกเลิกการจองเลข ${reservation.member_code} เลขนี้จะกลับมาใช้ในการออกเลขอัตโนมัติได้`}
                    title="ยกเลิกการจองเลขสมาชิก"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    ยกเลิกการจอง
                  </ConfirmSubmitButton>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-muted">ยังไม่มีเลขที่จองไว้</p>
        )}
      </div>

      {/* Suggestions for the member-number inputs elsewhere on the page. */}
      <datalist id={RESERVED_CODES_LIST_ID}>
        {reservations.map((reservation) => (
          <option key={reservation.id} value={reservation.member_code}>
            {reservation.note ?? "เลขที่จองไว้"}
          </option>
        ))}
      </datalist>
    </details>
  );
}
