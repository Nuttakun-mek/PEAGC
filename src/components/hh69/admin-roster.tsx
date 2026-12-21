"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/components/ui/styles";

/** Copies a ready-made message (falls back to a prompt in browsers without clipboard access). */
export function Hh69CopyTextButton({ className, label, text }: { className?: string; label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("คัดลอกข้อความนี้", text);
    }
  }
  return (
    <button className={className ?? buttonClass("secondary", "sm")} onClick={copy} type="button">
      {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
      <span aria-live="polite">{copied ? "คัดลอกแล้ว" : label}</span>
    </button>
  );
}
