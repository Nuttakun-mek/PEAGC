"use client";

import { ChevronDown } from "lucide-react";
import { useRef } from "react";

/**
 * "ตั้งค่าเพิ่มเติม": the rarely changed part of a form, folded. The fields are still posted while
 * folded, and it unfolds by itself when the browser finds a problem in one of them.
 */
export function MoreSettings({ children, hint, title = "ตั้งค่าเพิ่มเติม" }: { children: React.ReactNode; /** what is inside, e.g. "สถานะ รายละเอียด" */ hint: string; title?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details
      className="group/more rounded-lg border border-line bg-white"
      onInvalidCapture={() => {
        if (ref.current) ref.current.open = true;
      }}
      ref={ref}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          {title} <span className="font-normal text-ink-subtle">{hint}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-ink-subtle transition group-open/more:rotate-180" aria-hidden="true" />
      </summary>
      <div className="@container grid gap-4 border-t border-line p-4">{children}</div>
    </details>
  );
}
