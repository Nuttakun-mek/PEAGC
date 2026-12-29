"use client";

import { Check, Link2 } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/components/ui/styles";

/**
 * Copies a public link (the event page, or its sign-up form) so staff can paste it into a chat
 * group; the page has a preview image and description. Falls back to the share sheet / a prompt.
 */
export function EventsCopyLinkButton({
  label = "คัดลอกลิงก์กิจกรรม",
  path,
  size = "md",
  title,
  variant = "secondary",
}: {
  label?: string;
  path: string;
  size?: "sm" | "md" | "lg";
  title: string;
  /** "primary" where sending the link is the one thing to do next. */
  variant?: "primary" | "secondary";
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    const url = new URL(path, window.location.origin).toString();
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
    <button className={buttonClass(variant, size)} onClick={copy} type="button">
      {copied ? <Check className="size-4" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
      <span aria-live="polite">{copied ? "คัดลอกแล้ว" : label}</span>
    </button>
  );
}
