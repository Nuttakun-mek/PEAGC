import type { Metadata } from "next";

import { EntryLookupForm } from "@/components/entry/entry-lookup-form";
import { EventsPublicShell } from "@/components/events-public-shell";
import { card } from "@/components/ui/styles";

export const metadata: Metadata = { robots: { follow: false, index: false }, title: "ดูสถานะใบสมัคร" };

/** /apply: back to one's own entry with the number and the phone, for people without an account. */
export default function FindEntryPage() {
  return (
    <EventsPublicShell>
      <section className={card}>
        <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">ดูสถานะใบสมัคร</h1>
        <p className="mt-1 text-base text-ink-muted">ใช้เลขที่ใบสมัคร 6 ตัว กับเบอร์โทรที่กรอกไว้ตอนสมัคร</p>
        <EntryLookupForm />
      </section>
    </EventsPublicShell>
  );
}
