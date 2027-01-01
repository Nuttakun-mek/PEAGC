import Link from "next/link";

import { MemberSection } from "@/components/member-section";
import { PaymentEntryForm } from "@/components/payment-entry-form";
import { PromptPayPaymentCard } from "@/components/promptpay-payment-card";
import { MoreSettings } from "@/components/ui/more-settings";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatBaht, formatThaiDate, formatThaiDateTime } from "@/lib/display";
import { loadEntryPay } from "@/lib/entries/pay-load";
import type { EntryPayState } from "@/lib/entries/pay-state";
import { appIcons } from "@/lib/icons";
import { loadPaymentSettings } from "@/lib/payments/settings";
import { readVerification } from "@/lib/payments/verification";
import type { StatusTone } from "@/lib/status";
import { createAdminClient } from "@/lib/supabase/admin";

const badges: Record<Exclude<EntryPayState, "none">, { label: string; tone: StatusTone }> = {
  accepted: { label: "ชำระแล้ว", tone: "success" },
  checking: { label: "รอตรวจสลิป", tone: "warning" },
  payable: { label: "รอชำระ", tone: "warning" },
  "refund-due": { label: "รอคืนเงิน", tone: "warning" },
  refunded: { label: "คืนเงินแล้ว", tone: "neutral" },
  refused: { label: "สลิปไม่ผ่าน", tone: "danger" },
  waiting: { label: "ยังไม่ต้องโอน", tone: "neutral" },
};

type Entry = NonNullable<Awaited<ReturnType<typeof loadEntryPay>>>;

/** What the money is doing now and what the entrant does next: the first sentence, then the rest. */
function sentences({ canSend, event, payment, ref, registrationStatus, returned, state }: Entry): [string, ...string[]] {
  const amount = formatBaht(payment?.amount ?? event.fee);
  const verification = readVerification(payment?.verification);
  const contact = `ติดต่อเจ้าหน้าที่ชมรม แจ้งเลขที่ใบสมัคร ${ref}`;
  const inQueue = registrationStatus === "waitlist";
  const queueNote = "ตอนนี้คุณอยู่ในคิวสำรอง ถ้าไม่ได้ที่นั่ง ชมรมจะคืนเงินให้";

  switch (state) {
    case "payable":
      return [
        registrationStatus === "pending_review" ? "ชมรมยังไม่ได้รับสลิปของใบสมัครนี้" : "โอนค่าสมัครแล้วแนบสลิป เพื่อยืนยันที่นั่ง",
        ...(payment ? ["เงินของสลิปก่อนหน้านี้ ชมรมคืนให้แล้ว"] : []),
        ...(registrationStatus === "pending_review" ? ["โอนเงินแล้วแนบสลิปได้เลย ชมรมตรวจสิทธิ์และยอดเงินไปพร้อมกัน"] : []),
      ];
    case "waiting":
      return [
        "ยังไม่ต้องโอนเงิน",
        inQueue
          ? "คุณอยู่ในคิวสำรอง เมื่อได้ที่นั่งแล้ว วิธีโอนเงินจะขึ้นตรงนี้"
          : returned
            ? "แก้ใบสมัครแล้วส่งใหม่ก่อน เมื่อผ่านการตรวจแล้ว วิธีโอนเงินจะขึ้นตรงนี้"
            : "ชมรมตรวจสิทธิ์ก่อน เมื่อผ่านแล้ว วิธีโอนเงินจะขึ้นตรงนี้",
      ];
    case "checking":
      return [
        "ได้รับสลิปแล้ว เหรัญญิกกำลังตรวจยอดเงิน ไม่ต้องส่งซ้ำ",
        ...(registrationStatus === "pending_review" ? ["ชมรมตรวจสิทธิ์แยกจากยอดเงิน ต้องผ่านทั้งสองอย่างจึงได้ที่นั่ง"] : inQueue ? [queueNote] : []),
      ];
    case "accepted":
      return [
        `ชมรมได้รับเงิน ${amount} แล้ว`,
        ...(registrationStatus === "pending_review" ? ["เหลือการตรวจสิทธิ์ของชมรม"] : inQueue ? [queueNote] : []),
      ];
    case "refused":
      return [
        "สลิปไม่ผ่านการตรวจ",
        ...(verification.rejection ? [`เหตุผล: ${verification.rejection.reason}`] : []),
        canSend
          ? "ถ้าโอนเงินแล้ว ไม่ต้องโอนซ้ำ แนบสลิปที่ถูกต้องได้เลย"
          : inQueue
            ? `ตอนนี้คุณอยู่ในคิวสำรอง ยังไม่ต้องส่งสลิปใหม่ ถ้าโอนเงินไปแล้ว ${contact}`
            : `ถ้าโอนเงินไปแล้ว ${contact}`,
      ];
    case "refund-due":
      return [
        payment?.status === "approved" ? `ชมรมจะคืนเงิน ${amount}` : `ชมรมจะคืนเงิน ${amount} เมื่อตรวจพบว่าเงินเข้าบัญชีแล้ว`,
        `${contact} และบัญชีที่ให้โอนคืน`,
      ];
    default:
      return [`ชมรมคืนเงิน ${amount} แล้ว${verification.refund ? ` เมื่อวันที่ ${formatThaiDate(verification.refund.refunded_on)}` : ""}`];
  }
}

/** Paying for one entry: where to send the money, the slip form, the state of the payment, the receipt. For the entrant's page (no sign-in). */
export async function EntryPaymentSection({ token }: { token: string }) {
  const entry = await loadEntryPay(token);
  if (!entry || entry.state === "none") return null;
  const { canSend, event, payment, state } = entry;
  const settings = canSend ? await loadPaymentSettings(createAdminClient(), event.clubId) : null;
  const [headline, ...rest] = sentences(entry);
  const badge = badges[state];
  const card = canSend ? <PromptPayPaymentCard amount={event.fee} description={`ค่าสมัคร ${event.name}`} settings={settings} /> : null;

  return (
    <MemberSection
      action={<StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>}
      className="scroll-mt-20"
      description={event.fee > 0 ? `ค่าสมัคร ${formatBaht(event.fee)}` : undefined}
      icon={appIcons.payments}
      id="payment"
      title="ชำระเงิน"
    >
      <div className="space-y-4">
        <div aria-live="polite" className="space-y-1 text-sm text-ink-muted">
          <p className={`text-base font-semibold ${state === "refused" ? "text-danger" : "text-ink"}`}>{headline}</p>
          {rest.map((sentence) => (
            <p key={sentence}>{sentence}</p>
          ))}
          {payment?.transferred_at && state !== "payable" ? (
            <p className="tabular-nums">
              โอนเมื่อ {formatThaiDateTime(payment.transferred_at)}
              {payment.payer_name ? ` จากบัญชี ${payment.payer_name}` : ""}
            </p>
          ) : null}
        </div>

        {state === "refused" && card ? (
          // A refused slip does not mean paying twice, so the account is one press away instead of in front.
          <MoreSettings hint="ดูเมื่อต้องโอนใหม่" title="บัญชีของชมรม">
            {card}
          </MoreSettings>
        ) : (
          card
        )}
        {canSend ? <PaymentEntryForm payerName={payment?.payer_name || entry.fullName} today={entry.today} token={token} /> : null}
        {state === "accepted" && payment ? (
          <Link className={`${buttonClass("secondary")} w-full sm:w-auto`} href={`/receipts/${payment.id}?entry=${token}`}>
            <appIcons.payments aria-hidden="true" className="size-4" />
            ดูใบเสร็จ
          </Link>
        ) : null}
      </div>
    </MemberSection>
  );
}
