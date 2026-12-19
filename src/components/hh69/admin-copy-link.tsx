"use client";

import { Check, Link2 } from "lucide-react";
import { useState } from "react";

import { buttonClass, fieldInputClass } from "@/components/ui/styles";

/** Public link of a cohort with a copy button (falls back to the share sheet or a prompt). */
export function Hh69AdminCopyLink({ title, url }: { title: string; url: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      if (navigator.share) {
        await navigator.share({ title, url }).catch(() => undefined);
      } else {
        window.prompt("คัดลอกลิงก์นี้", url);
      }
    }
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <label className="min-w-0 flex-1">
        <span className="sr-only">ลิงก์สมัครเรียนของโครงการนี้</span>
        <input
          className={fieldInputClass("md", { margin: false })}
          onFocus={(event) => event.currentTarget.select()}
          readOnly
          value={url}
        />
      </label>
      <button className={`${buttonClass("secondary", "md")} shrink-0`} onClick={copy} type="button">
        {copied ? <Check className="size-4" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
        <span aria-live="polite">{copied ? "คัดลอกแล้ว" : "คัดลอกลิงก์"}</span>
      </button>
    </div>
  );
}
