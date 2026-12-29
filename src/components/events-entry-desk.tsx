"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { DeskAnswer } from "@/app/admin/events/[eventId]/actions";
import { type EntryFormAnswer, approveEntries } from "@/app/admin/events/[eventId]/entries/actions";
import { useDeskAction } from "@/components/events-entry-action";
import { type DeskEntry, type DeskEvent, EventsEntryCard } from "@/components/events-entry-card";
import { EventsEntryFinder } from "@/components/events-entry-finder";
import { EventsEntryForm } from "@/components/events-entry-form";
import { EventsEntryPress } from "@/components/events-entry-press";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatPhone, phoneHref } from "@/lib/display";
import { associationLabels, associationTones, reviewStatusLabels } from "@/lib/entries/labels";
import { entryPile, entryPiles, mayTick, moneyWords, personMatches, readyToApprove } from "@/lib/events/workflow-entries";
import { appIcons } from "@/lib/icons";

/** The person is approved, the money not yet. */
const slipLeft = (entry: DeskEntry) => entry.slip?.status === "review" && entryPile(entry) === "approved";
/** Still has to join the club; the event asks for it, so somebody phones them. */
const toPhone = (entry: DeskEntry) => entry.memberState === "none" && !["rejected", "withdrawn"].includes(entryPile(entry));

function startView(entries: DeskEntry[], first: DeskEntry | undefined) {
  if (first) return entryPile(first) === "withdrawn" ? "all" : entryPile(first);
  return entries.some((entry) => entryPile(entry) === "waiting") ? "waiting" : entries.some(slipLeft) ? "slips" : "all";
}

/**
 * The review desk: who still has to be looked at, opened one by one or approved together. When the
 * opened entry leaves the list, the next one opens by itself. Nothing leaves the page, so the search
 * and the ticks stay.
 */
export function EventsEntryDesk({
  canAdd,
  canDecideMoney,
  canSearchMembers,
  entries,
  event,
  startAdding,
  startEntry,
}: {
  canAdd: boolean;
  canDecideMoney: boolean;
  canSearchMembers: boolean;
  entries: DeskEntry[];
  event: DeskEvent;
  startAdding: boolean;
  /** The entry a link from another page points to. */
  startEntry: string | undefined;
}) {
  const first = entries.find((entry) => entry.id === startEntry);
  const [typed, setTyped] = useState("");
  const [viewKey, setViewKey] = useState<string>(() => startView(entries, first));
  /** `next` opens once `id` is no longer in the list. */
  const [opened, setOpened] = useState<{ id: string | null; next: string | null }>({ id: first?.id ?? null, next: null });
  /** The one form on screen: "new", or the entry being corrected. */
  const [form, setForm] = useState<string | null>(startAdding && canAdd ? "new" : null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const { banner, pending, run, say } = useDeskAction();
  const listRef = useRef<HTMLUListElement>(null);
  /** Bring the opened entry into view as soon as it is another one than `from`. */
  const follow = useRef<{ from: string | null } | null>(first ? { from: null } : null);

  const views = [
    ...entryPiles.map(({ key, label }) => ({ key: key as string, label, shows: (entry: DeskEntry) => entryPile(entry) === key })),
    ...(viewKey === "slips" || entries.some(slipLeft) ? [{ key: "slips", label: "เหลือตรวจสลิป", shows: slipLeft }] : []),
    { key: "all", label: "ทั้งหมด", shows: () => true },
    ...(event.requireClubMember ? [{ key: "phone", label: "ยังไม่สมัครสมาชิก", shows: toPhone }] : []),
  ];
  const view = views.find(({ key }) => key === viewKey) ?? views[0];
  const searching = Boolean(typed.trim());
  const listed = searching ? entries.filter((entry) => personMatches(typed, [entry.name, entry.values.employee_code, entry.ref, entry.values.phone, entry.member?.code])) : entries.filter(view.shows);
  const openId = listed.some(({ id }) => id === opened.id) ? opened.id : opened.next;
  const reviewing = view.key === "waiting" && !searching;
  const chosen = entries.filter((entry) => ticked.has(entry.id) && mayTick(entry));
  const many = chosen.length ? chosen : entries.filter(readyToApprove);

  useEffect(() => {
    if (!follow.current || !openId || openId === follow.current.from) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-entry="${openId}"]`);
    if (!row) return;
    follow.current = null;
    row.scrollIntoView({ block: "start" });
    row.querySelector<HTMLElement>("[aria-expanded]")?.focus({ preventScroll: true });
  });

  function toggle(id: string) {
    follow.current = null;
    setOpened({ id: id === openId ? null : id, next: null });
  }

  /** Runs what was decided about the opened entry. */
  function decide(entry: DeskEntry, action: () => Promise<DeskAnswer>) {
    const place = listed.indexOf(entry);
    const next = (listed[place + 1] ?? listed[place - 1])?.id ?? null;
    run(action, {
      done: ({ ok }) => {
        if (!ok) return;
        follow.current = { from: entry.id };
        setOpened({ id: entry.id, next });
      },
    });
  }

  const approveMany = () => run(() => approveEntries({ eventId: event.id, registrationIds: many.map(({ id }) => id) }), { done: ({ ok }) => ok && setTicked(new Set()) });

  /** The form is gone: back to the entry it was about. */
  function closeForm(id: string) {
    follow.current = { from: null };
    setForm(null);
    setOpened({ id, next: null });
  }
  function saved(answer: Extract<EntryFormAnswer, { ok: true }>) {
    say(answer);
    if (form === "new") setViewKey("all");
    closeForm(answer.registrationId);
  }

  const AddIcon = appIcons.add;
  const DownloadIcon = appIcons.download;
  return (
    <section className="mt-6 scroll-mt-20 rounded-xl border border-line bg-white shadow-card" id="entries">
      {banner}
      <div className="grid gap-4 border-b border-line p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-h2 font-semibold text-ink">ใบสมัคร</h2>
          <div className="flex flex-wrap gap-2">
            {canAdd ? (
              <button aria-expanded={form === "new"} className={buttonClass("secondary", "sm")} onClick={() => setForm(form === "new" ? null : "new")} type="button">
                <AddIcon aria-hidden="true" className="size-4" />
                เพิ่มผู้สมัครเอง
              </button>
            ) : null}
            {entries.length ? (
              <a className={buttonClass("secondary", "sm")} href={`/admin/events/${event.id}/export?type=entries`}>
                <DownloadIcon aria-hidden="true" className="size-4" />
                ใบสมัครทั้งหมด (CSV)
              </a>
            ) : null}
          </div>
        </div>
        {form === "new" ? (
          <div className="rounded-lg border border-line bg-canvas p-3 sm:p-4">
            <h3 className="font-semibold text-ink">เพิ่มผู้สมัครเอง</h3>
            <p className="mb-4 mt-0.5 text-sm text-ink-muted">สำหรับคนที่สมัครทางโทรศัพท์หรือกระดาษ ใบสมัครผ่านการตรวจสิทธิ์ทันที และเพิ่มได้แม้ปิดรับสมัครแล้ว</p>
            <EventsEntryForm event={event} onCancel={() => setForm(null)} onSaved={saved} />
          </div>
        ) : null}
        {entries.length ? (
          <EventsEntryFinder
            found={listed.length}
            onType={setTyped}
            onView={setViewKey}
            typed={typed}
            view={view.key}
            views={views.map(({ key, label, shows }) => ({ count: entries.filter(shows).length, key, label }))}
          />
        ) : null}
        {view.key === "phone" && !searching && listed.length ? (
          <p className="text-sm text-ink-muted">กิจกรรมนี้ขอให้ผู้สมัครเป็นสมาชิกชมรมก่อนวันแข่ง โทรบอกให้สมัครสมาชิกได้เลย ถ้ายังไม่สมัครก็ยังลงแข่งได้</p>
        ) : null}
        {reviewing && many.length ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <EventsEntryPress
              ask={{
                confirm: `อนุมัติ ${many.length} ใบ`,
                message: event.fee > 0 ? "อนุมัติเฉพาะสิทธิ์ สลิปค่าสมัครยังต้องตรวจทีละใบ" : "ผู้สมัครผ่านการตรวจสิทธิ์และพร้อมจัดก๊วน",
                title: chosen.length ? "อนุมัติที่เลือก?" : "อนุมัติทุกใบที่ข้อมูลตรงกับสมาคม?",
              }}
              disabled={pending}
              onPress={approveMany}
              size="md"
              variant="primary"
            >
              {chosen.length ? "อนุมัติที่เลือก" : "อนุมัติที่ข้อมูลตรงทั้งหมด"} (<span className="tabular-nums">{many.length}</span>)
            </EventsEntryPress>
            {chosen.length ? (
              <button className={buttonClass("ghost")} onClick={() => setTicked(new Set())} type="button">
                ไม่เลือกแล้ว
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <ul className="divide-y divide-line" ref={listRef}>
        {listed.map((entry) => {
          const open = openId === entry.id;
          const pile = entryPile(entry);
          const money = moneyWords(entry.payment, { owes: entry.owes, stopped: entry.status === "cancelled" });
          const undecided = pile === "waiting" || pile === "returned";
          return (
            <li className="scroll-mt-20 px-4 py-2.5 sm:px-5" data-entry={entry.id} key={entry.id}>
              <div className="flex items-start gap-2">
                {reviewing && mayTick(entry) ? (
                  <label className="-ml-2 flex size-11 shrink-0 cursor-pointer items-center justify-center">
                    <span className="sr-only">เลือก {entry.name}</span>
                    <input
                      checked={ticked.has(entry.id)}
                      className="size-5 accent-brand-600"
                      onChange={() => setTicked((current) => new Set(current.has(entry.id) ? [...current].filter((id) => id !== entry.id) : [...current, entry.id]))}
                      type="checkbox"
                    />
                  </label>
                ) : null}
                <button aria-expanded={open} className="min-h-12 min-w-0 flex-1 text-left" onClick={() => toggle(entry.id)} type="button">
                  <span className="flex items-center gap-1.5">
                    <span className="font-semibold text-ink">{entry.name}</span>
                    <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-ink-subtle transition ${open ? "rotate-180" : ""}`} />
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums text-ink-muted">
                    <span>{entry.values.employee_code}</span>
                    {event.divisions.length ? <span>{event.divisions.includes(entry.values.division) ? entry.values.division : "ไม่ระบุประเภท"}</span> : null}
                    <span>ส่งเมื่อ {entry.sentAt}</span>
                  </span>
                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                    {reviewing ? null : (
                      <StatusBadge kind="entryReview" status={pile === "withdrawn" ? null : entry.review}>
                        {pile === "withdrawn" ? "ถอนหรือยกเลิกแล้ว" : reviewStatusLabels[entry.review]}
                      </StatusBadge>
                    )}
                    {undecided && entry.association && entry.association !== "no_directory" ? <StatusBadge tone={associationTones[entry.association]}>{associationLabels[entry.association]}</StatusBadge> : null}
                    {money ? <StatusBadge tone={money.tone}>{money.label}</StatusBadge> : null}
                    {entry.status === "waitlist" ? <StatusBadge tone="info">คิวสำรอง</StatusBadge> : null}
                  </span>
                </button>
                {view.key === "phone" && phoneHref(entry.values.phone) ? (
                  <a className={`${buttonClass("secondary", "sm")} shrink-0 tabular-nums`} href={phoneHref(entry.values.phone)!}>
                    <span className="sr-only">โทรหา {entry.name} </span>
                    {formatPhone(entry.values.phone)}
                  </a>
                ) : null}
              </div>
              {open ? (
                <EventsEntryCard
                  canDecideMoney={canDecideMoney}
                  canSearchMembers={canSearchMembers}
                  editing={form === entry.id}
                  entry={entry}
                  event={event}
                  onEdit={(editing) => (editing ? setForm(entry.id) : closeForm(entry.id))}
                  onSaved={saved}
                  pending={pending}
                  run={(action) => decide(entry, action)}
                />
              ) : null}
            </li>
          );
        })}
      </ul>

      {listed.length ? null : (
        <div className="flex flex-col items-center gap-3 px-5 py-10 text-center text-sm text-ink-muted">
          <p>
            {searching
              ? `ไม่พบ “${typed.trim()}” ลองพิมพ์สั้นลง หรือค้นด้วยเบอร์โทร`
              : !entries.length
                ? "ยังไม่มีใบสมัคร ส่งลิงก์รับสมัครให้ผู้สมัครได้จากหน้าภาพรวม"
                : reviewing
                  ? "ตรวจครบแล้ว ไม่มีใบสมัครรอตรวจ"
                  : view.key === "slips"
                    ? "ตรวจสลิปครบแล้ว"
                    : "ไม่มีใบสมัครในมุมมองนี้"}
          </p>
          {entries.length ? null : (
            <Link className={buttonClass("secondary", "sm")} href={`/admin/events/${event.id}#signup`}>
              ไปที่ลิงก์รับสมัคร
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
