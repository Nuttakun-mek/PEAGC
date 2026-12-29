"use client";

import { startTransition, useActionState, useEffect, useMemo, useRef } from "react";

import { StatusBanner } from "@/components/status-banner";

/** What an action answers when it refuses: the sentence, and the name of the field it is about. */
export type FormAnswer = { field?: string; message: string | null };

/**
 * A staff form that answers a refusal in place: the sentence as a toast, the cursor in the field it
 * is about, and everything typed still there. (A success redirects, as every staff action does.)
 * Put `onSubmit` on the <form>, not action={…}: React would empty the form after the answer.
 */
export function useFormAnswer(action: (previous: FormAnswer, formData: FormData) => Promise<FormAnswer>) {
  const [answer, dispatch, pending] = useActionState(action, { message: null });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const field = answer.field ? formRef.current?.elements.namedItem(answer.field) : null;
    if (field instanceof HTMLElement) field.focus();
  }, [answer]);

  // One element per answer: typing on renders the form again and must not bring a closed toast back.
  const banner = useMemo(() => (answer.message ? <StatusBanner floating tone="error">{answer.message}</StatusBanner> : null), [answer]);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => dispatch(data));
  }

  return { banner, formRef, onSubmit, pending };
}
