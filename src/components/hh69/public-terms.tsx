"use client";

import { CheckCircle2 } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { hh69InlineParts, hh69ParseTerms } from "@/lib/hh69/admin";

export const HH69_TERMS_ID = "hh69-terms";
export const HH69_ACCEPT_ID = "hh69-accept";

function Inline({ text }: { text: string }) {
  return (
    <>
      {hh69InlineParts(text).map((part, index) =>
        part.bold ? (
          <strong className="font-semibold text-ink" key={index}>
            {part.text}
          </strong>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** The terms as plain React text (the same parser as the admin preview; never HTML). */
export function TermsBody({ markdown, noun = "ข้อกำหนด" }: { markdown: string; noun?: string }) {
  const blocks = useMemo(() => hh69ParseTerms(markdown), [markdown]);
  if (!blocks.length) return <p className="text-base text-ink-muted">ไม่มี{noun}เพิ่มเติม</p>;
  return (
    <div className="grid gap-3 text-base text-ink">
      {blocks.map((block, index) => {
        if (block.kind === "heading") {
          return block.level === 2 ? (
            <h3 className="text-h3 font-semibold text-ink" key={index}>
              <Inline text={block.text} />
            </h3>
          ) : (
            <h4 className="text-base font-semibold text-ink" key={index}>
              <Inline text={block.text} />
            </h4>
          );
        }
        if (block.kind === "list") {
          const List = block.ordered ? "ol" : "ul";
          return (
            <List className={`grid gap-1.5 pl-6 ${block.ordered ? "list-decimal" : "list-disc"}`} key={index}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inline text={item} />
                </li>
              ))}
            </List>
          );
        }
        return (
          <p className="whitespace-pre-line" key={index}>
            <Inline text={block.text} />
          </p>
        );
      })}
    </div>
  );
}

/**
 * Step 2 ข้อกำหนด. With must_scroll the applicant has to reach the end marker: on phones the
 * terms flow with the page (scrolling the page to the marker counts); from 640px up they sit in
 * a box at most 340px high with a reading progress bar. Then the "รับทราบ" tick.
 * Competitions use the same step for the club's announcement (noun "ประกาศ").
 */
export function Hh69TermsStep({
  accepted,
  invalidAccept,
  invalidBox,
  markdown,
  mustScroll,
  noun = "ข้อกำหนด",
  onAcceptChange,
  onReachEnd,
  reached,
  shakeClass,
}: {
  accepted: boolean;
  invalidAccept: boolean;
  invalidBox: boolean;
  markdown: string;
  mustScroll: boolean;
  noun?: string;
  onAcceptChange: (checked: boolean) => void;
  onReachEnd: () => void;
  reached: boolean;
  shakeClass: (domId: string) => string;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const reachEnd = useEffectEvent(() => onReachEnd());

  useEffect(() => {
    const end = endRef.current;
    if (!end) return;
    if (typeof IntersectionObserver === "undefined") {
      // Very old browsers: do not lock the applicant out.
      reachEnd();
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        reachEnd();
        observer.disconnect();
      }
    });
    observer.observe(end);
    return () => observer.disconnect();
  }, []);

  const onScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const box = event.currentTarget;
    const room = box.scrollHeight - box.clientHeight;
    setProgress(room > 0 ? Math.min(100, Math.round((box.scrollTop / room) * 100)) : 100);
  };
  const percent = reached ? 100 : progress;

  return (
    <div>
      <p className="text-base text-ink-muted">{mustScroll ? `อ่าน${noun}ให้ถึงข้อสุดท้าย แล้วติ๊กรับทราบ` : `อ่าน${noun} แล้วติ๊กรับทราบ`}</p>
      <div className={`mt-3 overflow-hidden rounded-lg border ${invalidBox ? "border-danger ring-4 ring-danger/15" : "border-line"} ${shakeClass(HH69_TERMS_ID)}`}>
        <div
          aria-label={noun}
          className="bg-white px-4 py-4 sm:max-h-[340px] sm:overflow-y-auto"
          id={HH69_TERMS_ID}
          onScroll={onScroll}
          role="region"
          tabIndex={0}
        >
          <TermsBody markdown={markdown} noun={noun} />
          <div className="mt-5 border-t border-dashed border-line pt-2 text-center text-xs text-ink-subtle" ref={endRef}>
            จบ{noun}
          </div>
        </div>
        {mustScroll ? (
          <div className="hidden items-center gap-3 border-t border-line bg-canvas px-4 py-2 sm:flex">
            <div
              aria-label={`อ่าน${noun}แล้ว`}
              aria-valuemax={100}
              aria-valuemin={0}
              aria-valuenow={percent}
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"
              role="progressbar"
            >
              <div className="h-full rounded-full bg-brand-600 transition-[width]" style={{ width: `${percent}%` }} />
            </div>
            <span className="text-xs font-medium tabular-nums text-ink-muted">อ่านแล้ว {percent}%</span>
          </div>
        ) : null}
      </div>
      {mustScroll ? (
        <p className={`mt-2 flex items-center gap-1.5 text-sm ${reached ? "font-medium text-success" : "text-ink-muted"}`} role="status">
          {reached ? (
            <>
              <CheckCircle2 className="size-4" aria-hidden="true" />
              อ่านถึงข้อสุดท้ายแล้ว
            </>
          ) : (
            `เลื่อนอ่านให้ถึงคำว่า “จบ${noun}” ก่อนติ๊กรับทราบ`
          )}
        </p>
      ) : null}
      <label
        className={`mt-4 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${
          invalidAccept ? "border-danger bg-danger-bg" : accepted ? "border-brand-600 bg-brand-50" : "border-line bg-white"
        } ${shakeClass(HH69_ACCEPT_ID)}`}
        id={HH69_ACCEPT_ID}
      >
        <input
          aria-invalid={invalidAccept || undefined}
          checked={accepted}
          className="mt-0.5 size-5 shrink-0"
          onChange={(event) => onAcceptChange(event.target.checked)}
          type="checkbox"
        />
        <span className="text-base font-medium text-ink">รับทราบ: ข้าพเจ้าอ่าน{noun}ครบแล้วและยอมรับ</span>
      </label>
    </div>
  );
}
