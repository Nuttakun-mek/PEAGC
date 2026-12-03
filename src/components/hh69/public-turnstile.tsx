"use client";

import { ShieldCheck } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

type TurnstileApi = {
  remove(widgetId: string): void;
  render(container: HTMLElement, options: Record<string, unknown>): string | undefined;
  reset(widgetId: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<TurnstileApi> | null = null;

/** Loads Cloudflare's script once per page (only when a site key is configured). */
export function hh69LoadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!scriptPromise) {
    scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SCRIPT_SRC;
      script.async = true;
      script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile missing")));
      script.onerror = () => {
        scriptPromise = null;
        script.remove();
        reject(new Error("turnstile failed to load"));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

/**
 * "ไม่ใช่บอท" check on the confirm step. Usually invisible (Cloudflare decides silently); shows a
 * checkbox only when it needs one. `resetSignal` changes after every confirm attempt so each
 * attempt uses a fresh single-use token.
 */
export function Hh69Turnstile({
  className = "",
  id,
  invalid,
  onToken,
  resetSignal,
  siteKey,
  verified,
}: {
  className?: string;
  id: string;
  invalid: boolean;
  onToken: (token: string | null) => void;
  resetSignal: number;
  siteKey: string;
  verified: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);
  const emit = useEffectEvent((token: string | null) => onToken(token));

  useEffect(() => {
    let cancelled = false;
    hh69LoadTurnstile()
      .then((api) => {
        if (cancelled || !box.current) return;
        widget.current =
          api.render(box.current, {
            action: "hh69-confirm", // checked again by the server (lib/hh69/turnstile.ts)
            appearance: "interaction-only",
            callback: (token: string) => {
              setFailed(false);
              emit(token);
            },
            "error-callback": () => {
              setFailed(true);
              emit(null);
            },
            "expired-callback": () => emit(null),
            language: "th",
            "refresh-expired": "auto",
            sitekey: siteKey,
            size: "flexible",
            theme: "light",
            "timeout-callback": () => emit(null),
          }) ?? null;
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey]);

  useEffect(() => {
    if (resetSignal && widget.current && window.turnstile) window.turnstile.reset(widget.current);
  }, [resetSignal]);

  return (
    <div
      className={`rounded-lg border px-3 py-2.5 ${invalid ? "border-danger bg-danger-bg" : "border-line bg-canvas"} ${className}`}
      id={id}
      tabIndex={-1}
    >
      <p className={`flex items-center gap-2 text-sm font-medium ${verified ? "text-success" : failed ? "text-danger" : "text-ink-muted"}`}>
        <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
        {verified ? "ตรวจแล้วว่าไม่ใช่บอท" : failed ? "ตรวจว่าไม่ใช่บอทไม่สำเร็จ ลองโหลดหน้าใหม่ หรือเปลี่ยนเครือข่าย" : "กำลังตรวจว่าไม่ใช่บอท…"}
      </p>
      <div className="mt-1 empty:mt-0" ref={box} />
    </div>
  );
}
