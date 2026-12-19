"use client";

import { Pause, Play, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { buttonClass } from "@/components/ui/styles";

/** Something the admin is doing that a refresh would get in the way of (typing, a confirm dialog). */
function isBusy() {
  if (document.querySelector("dialog[open]")) return true;
  const active = document.activeElement;
  return active instanceof HTMLElement && active.matches("input, textarea, select");
}

/**
 * Re-renders the server page every `seconds` (router.refresh: no reload, scroll and open panels
 * stay) while the tab is visible and the admin is not typing. Can be switched off.
 */
export function Hh69AdminAutoRefresh({ seconds = 10, updatedLabel }: { seconds?: number; updatedLabel: string }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && !isBusy()) startTransition(() => router.refresh());
    };
    const timer = window.setInterval(refresh, seconds * 1000);
    const onVisibility = () => {
      setHidden(document.visibilityState !== "visible");
      refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, router, seconds]);

  const state = pending
    ? "กำลังอัปเดต..."
    : !enabled
      ? "ปิดอัปเดตอัตโนมัติอยู่"
      : hidden
        ? "พักอัปเดตระหว่างไม่ได้เปิดหน้านี้"
        : `อัปเดตอัตโนมัติทุก ${seconds} วินาที`;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <p className="flex items-center gap-1.5 text-sm text-ink-muted" role="status">
        <RefreshCw className={`size-4 shrink-0 ${pending ? "animate-spin" : ""}`} aria-hidden="true" />
        <span>
          {state} · ข้อมูลเมื่อ <span className="tabular-nums">{updatedLabel}</span>
        </span>
      </p>
      <button aria-pressed={!enabled} className={buttonClass("ghost", "sm")} onClick={() => setEnabled((value) => !value)} type="button">
        {enabled ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
        {enabled ? "หยุดอัปเดต" : "เปิดอัปเดตอัตโนมัติ"}
      </button>
    </div>
  );
}
