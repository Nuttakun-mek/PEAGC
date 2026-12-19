import { X } from "lucide-react";

import { cancelLessonPackageOrder } from "@/app/member/lessons/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { buttonClass } from "@/components/ui/styles";
import { formatBaht, formatThaiDateTime } from "@/lib/display";
import type { CreditHistoryEntry } from "@/lib/lessons/credit-history";
import { formatCreditDelta } from "@/lib/lessons/labels";

// "ประวัติเครดิต" of one package (ledger rows newest first) and "ยกเลิกคำสั่งซื้อ" for an order that
// waits for payment without a slip. Used by LessonsMemberCredits on /member/lessons.

export function LessonsMemberCreditHistory({ entries }: { entries: CreditHistoryEntry[] | undefined }) {
  if (!entries?.length) return null;
  return (
    <details className="group/history mt-3 border-t border-line pt-1">
      <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-brand-600">ประวัติเครดิต ({entries.length} รายการ)</summary>
      <ul className="divide-y divide-line">
        {entries.map((entry) => (
          <li className="flex items-start justify-between gap-3 py-2.5" key={entry.id}>
            <div className="min-w-0">
              <p className="text-base text-ink">{entry.label}</p>
              {entry.detail ? <p className="text-sm text-ink-muted">{entry.detail}</p> : null}
              <p className="text-xs text-ink-subtle">{formatThaiDateTime(entry.created_at)}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className={`text-base font-semibold tabular-nums ${entry.delta > 0 ? "text-success" : "text-ink"}`}>{formatCreditDelta(entry.delta)}</p>
              <p className="text-xs tabular-nums text-ink-subtle">เหลือ {entry.balanceAfter}</p>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Cancel an order still waiting for payment, before any slip is sent. */
export function LessonsMemberCancelOrder({ demo, enrollmentId, packageName, price }: { demo: boolean; enrollmentId: string; packageName: string; price: number }) {
  return (
    <form action={cancelLessonPackageOrder} className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3">
      <input name="enrollmentId" type="hidden" value={enrollmentId} />
      <p className="min-w-0 flex-1 text-sm text-ink-muted">ไม่ต้องการแพ็กเกจนี้แล้วและยังไม่ได้โอนเงิน ยกเลิกคำสั่งซื้อได้</p>
      <ConfirmSubmitButton
        className={buttonClass("danger", "md")}
        confirmLabel="ยกเลิกคำสั่งซื้อ"
        disabled={demo}
        message={`ยกเลิกการสั่งซื้อ "${packageName}" (${formatBaht(price)})? ถ้ายังไม่ได้โอนเงิน ยกเลิกได้เลย ถ้าโอนแล้วให้แนบสลิปแทน`}
        title="ยกเลิกคำสั่งซื้อ"
      >
        <X className="size-4" aria-hidden="true" />
        ยกเลิกคำสั่งซื้อ
      </ConfirmSubmitButton>
    </form>
  );
}
