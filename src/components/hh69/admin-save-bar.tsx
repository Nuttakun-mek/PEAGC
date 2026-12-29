"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { SubmitButton } from "@/components/submit-button";
import { buttonClass } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";

const LEAVE_MESSAGE = "ยังไม่ได้บันทึกการแก้ไข ออกจากหน้านี้แล้วการแก้ไขจะหายไป ออกเลยไหม";

/** Everything the form would post now, so "changed" means a different value, not a touched field. */
function snapshot(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form)].map(([name, value]) => [name, typeof value === "string" ? value : value.name]));
}

/**
 * The one save button of a long form, in a bar that stays at the bottom of the screen (above the
 * phone tab bar). It says whether anything was changed, and asks before the page is left with
 * changes not saved: closing or reloading the tab (beforeunload) and links inside the app.
 * Put it as the last child of the <form>; the form should be keyed by what was saved so the bar
 * starts clean after each save.
 */
export function Hh69SaveBar({
  disabled,
  hint,
  label,
  pending: sentByPage,
}: {
  disabled: boolean;
  /** shown while nothing is changed */
  hint: string;
  label: string;
  /** For a form its page sends itself (onSubmit + transition): the browser's form status does not see that. */
  pending?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [dirty, setDirty] = useState(false);
  const status = useFormStatus();
  const pending = sentByPage ?? status.pending;
  // While the save is on its way, leaving the page is what should happen.
  const sending = useRef(false);
  useEffect(() => {
    sending.current = pending;
  }, [pending]);
  const SaveIcon = appIcons.save;

  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const saved = snapshot(form);
    let frame = 0;
    const changed = () => !sending.current && snapshot(form) !== saved;
    // Pickers write hidden inputs without input events, so watch the form's attributes too.
    const check = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setDirty(changed()));
    };
    const observer = new MutationObserver(check);
    observer.observe(form, { attributes: true, attributeFilter: ["value", "checked"], childList: true, subtree: true });
    form.addEventListener("input", check);
    form.addEventListener("change", check);
    form.addEventListener("click", check);

    const onSubmit = () => {
      sending.current = true;
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!changed()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    // Links inside the app change the page without unloading it: ask before they do.
    const onLinkClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      const to = new URL(link.href, window.location.href);
      if (to.pathname === window.location.pathname && to.search === window.location.search) return; // same page, e.g. #section
      if (!changed() || window.confirm(LEAVE_MESSAGE)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    form.addEventListener("submit", onSubmit);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onLinkClick, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      form.removeEventListener("input", check);
      form.removeEventListener("change", check);
      form.removeEventListener("click", check);
      form.removeEventListener("submit", onSubmit);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onLinkClick, true);
    };
  }, []);

  return (
    <div
      className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex flex-col gap-2 rounded-xl border border-line bg-white/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between lg:bottom-3"
      ref={ref}
    >
      <p aria-live="polite" className={`text-sm ${dirty ? "font-semibold text-warning" : "text-ink-muted"}`}>
        {dirty ? "มีการแก้ไขที่ยังไม่บันทึก" : hint}
      </p>
      <SubmitButton className={`${buttonClass("primary", "lg")} w-full sm:w-fit`} disabled={disabled || pending} pendingText="กำลังบันทึก...">
        <SaveIcon aria-hidden="true" className="size-4" />
        {sentByPage ? "กำลังบันทึก..." : label}
      </SubmitButton>
    </div>
  );
}
