"use client";

import { Ban, Check, ExternalLink, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { type DeskAnswer, updateAttendance } from "@/app/admin/events/[eventId]/actions";
import { type EntryFormAnswer, approveEntry, decideEntry, linkEntry } from "@/app/admin/events/[eventId]/entries/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { EventsEntryForm } from "@/components/events-entry-form";
import { EventsEntryPress } from "@/components/events-entry-press";
import { PaymentsSlipPreview } from "@/components/payments-slip-preview";
import { MoreSettings } from "@/components/ui/more-settings";
import { buttonClass, fieldHint, fieldInput, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatBaht, formatFee, formatPhone, formatThaiDateTime, orUnset, phoneHref } from "@/lib/display";
import type { EntryValues } from "@/lib/entries/input";
import { type AssociationResult, type EntrantMemberState, type ReviewStatus, associationHints, associationLabels, entrantMemberLabels } from "@/lib/entries/labels";
import type { EntryPaymentState } from "@/lib/entries/state";
import { entryPile, refundWarning } from "@/lib/events/workflow-entries";
import type { SearchHit, SearchResponse } from "@/lib/palette";

export type EntrySlip = {
  amount: number;
  fileId: string | null;
  mimeType: string | null;
  payer: string | null;
  /** The bank's number of the transfer. */
  reference: string | null;
  status: string;
  transferredAt: string | null;
  /** What the automatic checks did not like. */
  warnings: string[];
};

export type DeskEntry = {
  association: AssociationResult | null;
  checkedIn: boolean;
  /** The association's record, where it differs from what was typed. */
  directory: { associationCode: string | null; department: string | null; name: string } | null;
  /** Personal data was erased after the event. */
  erased: boolean;
  id: string;
  member: { code: string | null; id: string } | null;
  memberState: EntrantMemberState | null;
  name: string;
  owes: boolean;
  payment: EntryPaymentState | null;
  /** What staff told the entrant. */
  reason: string | null;
  ref: string;
  review: ReviewStatus;
  /** "30 ธ.ค. 69 · 09:12 น." */
  sentAt: string;
  /** Finance roles only. */
  slip: EntrySlip | null;
  status: string;
  /** An approved member with the same employee code, but another name. */
  suggested: { id: string; name: string } | null;
  values: EntryValues;
};

export type DeskEvent = {
  associationLookup: { label: string | null; url: string } | null;
  divisions: string[];
  fee: number;
  id: string;
  requireAssociation: boolean;
  requireClubMember: boolean;
};

/** Ready-made reasons; each can be changed before it is sent. */
const reasons = [
  "รหัสพนักงานไม่ตรงกับชื่อ-นามสกุล กรุณาแก้ให้ตรงกับบัตรพนักงาน",
  "เลขสมาชิกสมาคมสโมสรไม่ถูกต้อง กรุณาค้นหาเลขจากลิงก์ในใบสมัครแล้วแก้ไข",
  "ยังไม่พบว่าเป็นสมาชิกสมาคมสโมสร กรุณาติดต่อสมาคม",
  "โทรติดต่อไม่ได้ กรุณาแก้เบอร์โทร",
];

type Fact = { label: string; ok?: boolean; value: React.ReactNode };

/** One source and its facts, marked where they were compared with another source. */
function Facts({ children, facts, title }: { children?: React.ReactNode; facts: Fact[]; title: string }) {
  return (
    <section className="min-w-0 rounded-lg border border-line bg-white p-3">
      <h3 className="text-xs font-semibold text-ink-subtle">{title}</h3>
      {children}
      <dl className="mt-2 grid gap-1.5 text-sm">
        {facts.map(({ label, ok, value }) => (
          <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-baseline gap-2" key={label}>
            <dt className="text-ink-subtle">{label}</dt>
            <dd className={`flex min-w-0 flex-wrap items-baseline gap-x-1.5 break-words tabular-nums ${ok === false ? "font-semibold text-warning" : "text-ink"}`}>
              {value || "-"}
              {ok === undefined ? null : ok ? (
                <Check aria-label="ตรงกัน" className="size-3.5 shrink-0 self-center text-success" role="img" />
              ) : (
                <X aria-label="ไม่ตรงกัน" className="size-3.5 shrink-0 self-center text-warning" role="img" />
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const same = (one: string, other: string | null) => one.replace(/\s/g, "").toUpperCase() === (other ?? "").replace(/\s/g, "").toUpperCase();

/** One entry, opened: what was typed beside what the association and the bank slip say, and the decision. */
export function EventsEntryCard({
  canDecideMoney,
  canSearchMembers,
  editing,
  entry,
  event,
  onEdit,
  onSaved,
  pending,
  run,
}: {
  canDecideMoney: boolean;
  canSearchMembers: boolean;
  editing: boolean;
  entry: DeskEntry;
  event: DeskEvent;
  onEdit: (editing: boolean) => void;
  onSaved: (answer: Extract<EntryFormAnswer, { ok: true }>) => void;
  pending: boolean;
  run: (action: () => Promise<DeskAnswer>) => void;
}) {
  // Somebody with the same code is worth looking at right away.
  const [linking, setLinking] = useState(Boolean(entry.suggested));
  const target = { eventId: event.id, registrationId: entry.id };
  const { association, directory, member, slip, suggested, values } = entry;

  if (entry.erased) return <p className="mt-2 rounded-lg bg-canvas p-3 text-sm text-ink-muted">ลบข้อมูลส่วนตัวของใบสมัครนี้แล้ว</p>;
  if (editing) {
    return (
      <div className="mt-2 rounded-lg border border-line bg-canvas p-3 sm:p-4">
        <EventsEntryForm entry={{ id: entry.id, memberId: member?.id ?? null, values }} event={event} onCancel={() => onEdit(false)} onSaved={onSaved} />
      </div>
    );
  }

  const pile = entryPile(entry);
  const undecided = pile === "waiting" || pile === "returned";
  const ended = pile === "rejected" || pile === "withdrawn";
  const slipWaits = canDecideMoney && !ended && slip?.status === "review";
  const differs = undecided && association && !["ok", "no_directory"].includes(association) ? association : null;
  const goesBack = refundWarning(entry.payment);
  const phone = phoneHref(values.phone);
  const paymentPage = `/admin/payments?event=${event.id}&registration=${entry.id}#registration-${entry.id}`;

  const approve = (what: { money: boolean; person: boolean }) => run(() => approveEntry({ ...target, ...what }));
  /** Something does not match: approving asks once more. */
  const ask = differs ? { confirm: "ตรวจแล้ว อนุมัติ", message: `${associationLabels[differs]} อนุมัติแล้วผู้สมัครผ่านไปขั้นต่อไปทันที`, title: `อนุมัติ ${entry.name}?` } : undefined;

  return (
    <div className="mt-2 grid gap-3 rounded-lg bg-canvas p-3 sm:p-4">
      {differs ? <p className="text-sm text-warning">{associationHints[differs]}</p> : null}
      {entry.reason ? (
        <p className="rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm text-ink">
          <span className="font-semibold">แจ้งผู้สมัครแล้ว:</span> {entry.reason}
        </p>
      ) : null}

      <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Facts
          facts={[
            { label: "ชื่อ", value: [values.title_prefix, entry.name].filter(Boolean).join(" ") },
            { label: "รหัสพนักงาน", value: values.employee_code },
            {
              label: "เลขสมาคมฯ",
              value: (
                <>
                  {orUnset(values.association_code)}
                  {event.associationLookup && undecided && association !== "ok" ? (
                    <a className="inline-flex min-h-11 items-center gap-1 font-medium text-brand-600 hover:underline sm:min-h-0" href={event.associationLookup.url} rel="noopener noreferrer" target="_blank">
                      ค้นหา
                      <ExternalLink aria-hidden="true" className="size-3.5" />
                      <span className="sr-only">เลขสมาชิกสมาคมสโมสร (เปิดหน้าใหม่)</span>
                    </a>
                  ) : null}
                </>
              ),
            },
            { label: "สังกัด", value: values.department },
            { label: "เบอร์โทร", value: phone ? <a className="inline-flex min-h-11 items-center font-medium text-brand-600 hover:underline sm:min-h-0" href={phone}>{formatPhone(values.phone)}</a> : values.phone },
            ...(event.divisions.length ? [{ label: "ประเภท", value: values.division }] : []),
            { label: "แต้มต่อที่แจ้ง", value: values.handicap },
            {
              label: "สมาชิกชมรม",
              value: member ? (
                <Link className="inline-flex min-h-11 items-center font-medium text-brand-600 hover:underline sm:min-h-0" href={`/admin/members/${member.id}`}>
                  {member.code ?? "ดูข้อมูลสมาชิก"}
                </Link>
              ) : (
                entry.memberState && entrantMemberLabels[entry.memberState]
              ),
            },
          ]}
          title={`ที่กรอกมา · ใบสมัครเลขที่ ${entry.ref}`}
        />
        {directory ? (
          <Facts
            facts={[
              { label: "ชื่อ", ok: association === "name_differs" ? false : undefined, value: directory.name },
              { label: "เลขสมาคมฯ", ok: values.association_code ? same(values.association_code, directory.associationCode) : undefined, value: directory.associationCode },
              { label: "สังกัด", value: directory.department },
              ...(association === "inactive" ? [{ label: "สถานะ", ok: false, value: "พ้นสมาชิกหรือถูกระงับ" }] : []),
            ]}
            title="ในข้อมูลสมาคม ของรหัสนี้"
          />
        ) : null}
        {slip ? (
          <Facts
            facts={[
              { label: "ค่าสมัคร", value: formatFee(event.fee) },
              { label: "ยอดที่ส่ง", ok: slip.amount === event.fee, value: formatBaht(slip.amount) },
              { label: "ชื่อบัญชีที่โอน", value: slip.payer },
              { label: "เวลาที่โอน", value: formatThaiDateTime(slip.transferredAt) },
              { label: "เลขอ้างอิง", value: slip.reference },
            ]}
            title="สลิปค่าสมัคร"
          >
            {slip.warnings.length ? (
              <ul className="mt-2 grid gap-1 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
                {slip.warnings.map((warning) => <li key={warning}>{warning}</li>)}
              </ul>
            ) : null}
            {slip.fileId ? (
              <div className="mt-2">
                <PaymentsSlipPreview href={`/admin/payments/proof/${slip.fileId}`} mimeType={slip.mimeType} />
              </div>
            ) : null}
          </Facts>
        ) : null}
      </div>

      {undecided || slipWaits ? (
        <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
          {undecided && slipWaits ? (
            <>
              <EventsEntryPress ask={ask} disabled={pending} onPress={() => approve({ money: true, person: true })} size="lg" variant="primary">
                อนุมัติสิทธิ์และยอดเงิน
              </EventsEntryPress>
              <EventsEntryPress ask={ask} disabled={pending} onPress={() => approve({ money: false, person: true })} size="lg">
                อนุมัติเฉพาะสิทธิ์
              </EventsEntryPress>
            </>
          ) : (
            <EventsEntryPress ask={ask} disabled={pending} onPress={() => approve({ money: slipWaits, person: undecided })} size="lg" variant="primary">
              {slipWaits ? "อนุมัติยอดเงิน" : "อนุมัติสิทธิ์"}
            </EventsEntryPress>
          )}
          {slipWaits ? (
            <Link className="inline-flex min-h-11 items-center text-sm font-medium text-ink-muted underline underline-offset-4 hover:text-brand-600" href={paymentPage}>
              ยอดไม่ตรงหรือสลิปใช้ไม่ได้ ไปหน้าตรวจสลิป
            </Link>
          ) : null}
        </div>
      ) : null}

      {undecided ? (
        <MoreSettings hint="ผู้สมัครเห็นเหตุผล" title="ส่งกลับให้แก้ไข หรือไม่รับ">
          <DeclineForm
            goesBack={goesBack}
            id={entry.id}
            name={entry.name}
            onDecide={(decision, reason) => run(() => decideEntry({ ...target, decision, reason }))}
            pending={pending}
            sentReason={pile === "returned" ? entry.reason : null}
          />
        </MoreSettings>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {ended && goesBack && canDecideMoney ? <Link className={buttonClass("secondary", "sm")} href={paymentPage}>บันทึกการคืนเงิน</Link> : null}
        {pile === "rejected" ? (
          <EventsEntryPress disabled={pending} onPress={() => run(() => decideEntry({ ...target, decision: "reopen" }))}>เปิดตรวจใหม่</EventsEntryPress>
        ) : null}
        {ended ? null : <EventsEntryPress disabled={pending} onPress={() => onEdit(true)}>แก้ไขข้อมูล</EventsEntryPress>}
        {ended || member || (!suggested && !canSearchMembers) ? null : (
          <button aria-expanded={linking} className={buttonClass("secondary", "sm")} onClick={() => setLinking(!linking)} type="button">
            เชื่อมกับสมาชิก
          </button>
        )}
        {ended || entry.checkedIn ? null : (
          <EventsEntryPress
            ask={{ confirm: "ยกเลิกใบสมัคร", message: [`ใช้เมื่อ ${entry.name} ขอถอนตัว ที่นั่งจะไปที่คิวสำรองคนถัดไป`, goesBack].filter(Boolean).join(" · ") }}
            disabled={pending}
            onPress={() => run(() => updateAttendance({ ...target, action: "cancel" }))}
            variant="danger"
          >
            ยกเลิกใบสมัคร
          </EventsEntryPress>
        )}
      </div>
      {linking && !member && !ended ? (
        <LinkMember canSearch={canSearchMembers} onLink={(memberId) => run(() => linkEntry({ ...target, memberId }))} pending={pending} suggested={suggested} />
      ) : null}
    </div>
  );
}

/** One reason, two ways out: the entrant corrects it, or the entry ends here. */
function DeclineForm({
  goesBack,
  id,
  name,
  onDecide,
  pending,
  sentReason,
}: {
  goesBack: string | null;
  id: string;
  name: string;
  onDecide: (decision: "reject" | "return", reason: string) => void;
  pending: boolean;
  /** What was sent last time, to change and send again. */
  sentReason: string | null;
}) {
  const [reason, setReason] = useState(sentReason ?? "");
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const { submitter } = event.nativeEvent as SubmitEvent;
        onDecide((submitter as HTMLButtonElement).value as "reject" | "return", reason);
      }}
    >
      <div>
        <label className={fieldLabel} htmlFor={`reason-${id}`}>เหตุผลถึงผู้สมัคร</label>
        <input
          autoComplete="off"
          className={fieldInput}
          data-required-message="เขียนเหตุผลถึงผู้สมัครก่อน"
          id={`reason-${id}`}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          placeholder="พิมพ์เอง หรือแตะเลือกด้านล่าง"
          required
          value={reason}
        />
        <div aria-label="เหตุผลสำเร็จรูป" className="mt-2 grid gap-1.5" role="group">
          {reasons.map((text) => (
            <button className="min-h-11 rounded-lg border border-line bg-white px-3 py-2 text-left text-sm text-ink-muted transition hover:border-brand-600 hover:text-brand-600" key={text} onClick={() => setReason(text)} type="button">
              {text}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-2 sm:flex sm:flex-wrap sm:justify-end">
        <button className={buttonClass("secondary")} disabled={pending} type="submit" value="return">
          <Undo2 aria-hidden="true" className="size-4" />
          ส่งกลับให้แก้ไข
        </button>
        <ConfirmSubmitButton
          className={buttonClass("danger")}
          confirmLabel="ไม่รับสมัคร"
          disabled={pending}
          message={["ใบสมัครนี้จบที่นี่ ที่นั่งจะไปที่คิวสำรองคนถัดไป เปิดตรวจใหม่ได้ภายหลัง", goesBack].filter(Boolean).join(" · ")}
          title={`ไม่รับสมัคร ${name}?`}
          value="reject"
        >
          <Ban aria-hidden="true" className="size-4" />
          ไม่รับสมัคร
        </ConfirmSubmitButton>
      </div>
    </form>
  );
}

/** The member this entry belongs to: whoever has the same code first, else searched by name or code. */
function LinkMember({ canSearch, onLink, pending, suggested }: { canSearch: boolean; onLink: (memberId: string) => void; pending: boolean; suggested: DeskEntry["suggested"] }) {
  const [hits, setHits] = useState<Pick<SearchHit, "detail" | "id" | "label">[] | null>(null);

  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get("member") ?? "").trim();
    if (typed.length < 2) return;
    const response = await fetch(`/api/admin/search?q=${encodeURIComponent(typed)}`).catch(() => null);
    const found = response?.ok ? ((await response.json()) as SearchResponse) : null;
    setHits(found?.groups.find((group) => group.key === "members")?.items ?? []);
  }

  const people = hits ?? (suggested ? [{ detail: "รหัสพนักงานเดียวกัน", id: suggested.id, label: suggested.name }] : []);
  return (
    <div className="grid gap-3 rounded-lg border border-line bg-white p-3">
      <ul className="grid gap-2">
        {people.map((person) => (
          <li className="flex flex-wrap items-center justify-between gap-2" key={person.id}>
            <span className="min-w-0 text-sm">
              <span className="font-semibold text-ink">{person.label}</span>
              {person.detail ? <span className="block text-ink-muted">{person.detail}</span> : null}
            </span>
            <EventsEntryPress
              ask={{ confirm: "เชื่อมกับคนนี้", message: `ใบสมัคร การชำระเงิน และผลแข่งจะอยู่ในประวัติของ ${person.label} เชื่อมแล้วแยกออกเองไม่ได้` }}
              disabled={pending}
              onPress={() => onLink(person.id)}
            >
              เชื่อมกับคนนี้
            </EventsEntryPress>
          </li>
        ))}
      </ul>
      {hits && !hits.length ? <p aria-live="polite" className="text-sm text-ink-muted">ไม่พบสมาชิก ลองพิมพ์ชื่อหรือรหัสสั้นลง</p> : null}
      {canSearch ? (
        <form onSubmit={search} role="search">
          <label className={fieldLabel} htmlFor="link-member">ค้นหาสมาชิกคนอื่น</label>
          <span className="mt-1.5 flex gap-2">
            <input autoComplete="off" className={fieldInputClass("md", { margin: false })} id="link-member" name="member" placeholder="ชื่อ รหัสพนักงาน หรือเลขสมาชิก" type="search" />
            <button className={`${buttonClass("secondary")} shrink-0`} type="submit">ค้นหา</button>
          </span>
          <span className={fieldHint}>เชื่อมได้เฉพาะสมาชิกที่อนุมัติแล้ว</span>
        </form>
      ) : null}
    </div>
  );
}
