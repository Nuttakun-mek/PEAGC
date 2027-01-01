"use client";

import { BellOff, BellRing } from "lucide-react";
import { useEffect, useState } from "react";

import { pushSubscriptionSaved, removePushSubscription, savePushSubscription } from "@/app/member/push-actions";
import { buttonClass } from "@/components/ui/styles";

type State = "checking" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "working";

function keyBytes(base64url: string) {
  const padded = `${base64url}${"=".repeat((4 - (base64url.length % 4)) % 4)}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** "iPhone Safari", "Android Chrome"… so a member can tell their devices apart (nothing more). */
function deviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "อุปกรณ์อื่น";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "เบราว์เซอร์";
  return `${os} ${browser}`;
}

const messages: Record<string, string> = {
  failed: "เปิดไม่สำเร็จ ลองอีกครั้ง",
  invalid: "เบราว์เซอร์นี้ส่งข้อมูลไม่ครบ ลองเบราว์เซอร์อื่น",
  "signed-out": "กรุณาเข้าสู่ระบบอีกครั้ง",
};

/**
 * "แจ้งเตือนบนเครื่องนี้": turns Web Push on or off for this browser. Each device is its own: a
 * member who wants it on their phone and computer presses it on both. On iPhone it works only
 * from the home-screen app (iOS 16.4+), so the button explains that first.
 */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<State>("checking");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (!cancelled) setState(ios && !standalone ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        if (!cancelled) setState("denied");
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration("/");
      const current = await registration?.pushManager.getSubscription();
      const saved = current ? await pushSubscriptionSaved(current.endpoint) : false;
      if (!cancelled) setState(saved && Notification.permission === "granted" ? "on" : "off");
    }
    check().catch(() => {
      if (!cancelled) setState("off");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function turnOn() {
    setError(null);
    setState("working");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ applicationServerKey: keyBytes(publicKey), userVisibleOnly: true }));
      const result = await savePushSubscription(subscription.toJSON(), deviceName());
      if (!result.ok) {
        setError(messages[result.error] ?? messages.failed);
        setState("off");
        return;
      }
      setState("on");
    } catch {
      setError(messages.failed);
      setState("off");
    }
  }

  async function turnOff() {
    setError(null);
    setState("working");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await removePushSubscription(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setState("off");
    } catch {
      setError("ปิดไม่สำเร็จ ลองอีกครั้ง");
      setState("on");
    }
  }

  if (state === "checking") return null;

  return (
    <div className="rounded-lg bg-canvas px-3 py-3 text-sm" data-push={state}>
      {state === "on" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-ink">
            <BellRing aria-hidden="true" className="size-4 text-brand-600" />
            เปิดแจ้งเตือนบนเครื่องนี้แล้ว
          </p>
          <button className={buttonClass("ghost", "sm")} onClick={turnOff} type="button">
            <BellOff aria-hidden="true" className="size-4" />
            ปิดบนเครื่องนี้
          </button>
        </div>
      ) : state === "ios-install" ? (
        <p className="text-ink-muted">อยากได้แจ้งเตือนบน iPhone: กดปุ่มแชร์ใน Safari แล้วเลือก &quot;เพิ่มไปยังหน้าจอโฮม&quot; จากนั้นเปิดจากไอคอนชมรมแล้วกดเปิดแจ้งเตือนที่นี่</p>
      ) : state === "unsupported" ? (
        <p className="text-ink-muted">เบราว์เซอร์นี้รับแจ้งเตือนไม่ได้ ดูแจ้งเตือนได้ในรายการด้านล่าง</p>
      ) : state === "denied" ? (
        <p className="text-ink-muted">เครื่องนี้ปิดการแจ้งเตือนของเว็บชมรมไว้ เปิดได้ที่การตั้งค่าเบราว์เซอร์ &gt; การแจ้งเตือน</p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-ink-muted">ให้แจ้งเตือนเด้งบนมือถือหรือคอมเครื่องนี้ เมื่อมีข่าวคาบเรียนหรือผลการสมัคร</p>
          <button className={buttonClass("secondary", "sm")} disabled={state === "working"} onClick={turnOn} type="button">
            <BellRing aria-hidden="true" className="size-4" />
            {state === "working" ? "กำลังบันทึก..." : "เปิดแจ้งเตือนบนเครื่องนี้"}
          </button>
        </div>
      )}
      {error ? (
        <p className="mt-2 text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
