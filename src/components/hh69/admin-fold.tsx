"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

const storeKey = (id: string) => `hh69-fold:${typeof window === "undefined" ? "" : window.location.pathname}:${id}`;

/**
 * One headed section of a long settings page that folds (<details>). The heading and a one-line
 * summary of what is saved stay on screen while folded; the fields inside are still posted.
 *
 * Opens by itself when the address ends in #<id>, when the browser finds a problem in one of its
 * fields, or when it was open before the page reloaded after a save (kept for this tab only).
 */
export function Hh69Fold({
  children,
  defaultOpen = false,
  id,
  summary,
  title,
  tone = "default",
}: {
  children: ReactNode;
  defaultOpen?: boolean;
  id: string;
  /** what is saved now, e.g. "8 ครั้ง · งดเรียน 2 วัน" */
  summary?: ReactNode;
  title: string;
  tone?: "danger" | "default";
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  // Open or shut is kept by the <details> itself; the effects only open it from outside.
  useEffect(() => {
    const fromHash = () => {
      const details = ref.current;
      if (!details || window.location.hash !== `#${id}`) return false;
      details.open = true;
      // After the fields are shown, so the page lands on the heading.
      requestAnimationFrame(() => details.scrollIntoView({ block: "start" }));
      return true;
    };
    if (!fromHash() && ref.current) {
      const kept = window.sessionStorage.getItem(storeKey(id));
      if (kept) ref.current.open = kept === "1";
    }
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [id]);

  return (
    <details
      className={`group/fold scroll-mt-24 rounded-xl border bg-white shadow-card ${tone === "danger" ? "border-danger/30" : "border-line"}`}
      id={id}
      onInvalidCapture={(event) => {
        event.currentTarget.open = true;
      }}
      onToggle={(event) => window.sessionStorage.setItem(storeKey(id), event.currentTarget.open ? "1" : "0")}
      open={defaultOpen}
      ref={ref}
    >
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className={`block text-base font-semibold ${tone === "danger" ? "text-danger" : "text-ink"}`}>{title}</span>
          {summary ? <span className="mt-0.5 block text-sm text-ink-muted">{summary}</span> : null}
        </span>
        <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-ink-subtle transition group-open/fold:rotate-180" />
      </summary>
      <div className="grid gap-4 border-t border-line p-4 sm:p-5">{children}</div>
    </details>
  );
}
