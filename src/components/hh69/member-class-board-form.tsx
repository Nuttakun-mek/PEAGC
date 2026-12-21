"use client";

import { useFormStatus } from "react-dom";

function Fields({ children, disabled }: { children: React.ReactNode; disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <>
      <fieldset className="contents" disabled={disabled || pending}>
        {children}
      </fieldset>
      <p className={pending ? "fixed inset-x-4 bottom-6 z-50 mx-auto w-fit rounded-lg bg-ink px-4 py-2.5 text-sm font-medium text-white shadow-card" : "sr-only"} role="status">
        {pending ? "กำลังบันทึก..." : ""}
      </p>
    </>
  );
}

/** One form around a list of buttons: while one is being sent, none of the others can be pressed. */
export function ClassBoardForm({ action, children, disabled }: { action: (formData: FormData) => Promise<void>; children: React.ReactNode; disabled: boolean }) {
  return (
    <form action={action}>
      <Fields disabled={disabled}>{children}</Fields>
    </form>
  );
}
