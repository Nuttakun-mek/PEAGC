"use client";

import { unstable_rethrow } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import type { DeskAnswer } from "@/app/admin/events/[eventId]/actions";
import { StatusBanner } from "@/components/status-banner";

/** For the staff lists of an event: runs an action without leaving the page and shows its answer as a toast. */
export function useDeskAction() {
  const [answer, setAnswer] = useState<DeskAnswer | null>(null);
  const [pending, startTransition] = useTransition();
  // One element per answer: rendering again while typing must not bring a closed toast back.
  const banner = useMemo(() => (answer ? <StatusBanner floating tone={answer.ok ? "success" : "error"}>{answer.message}</StatusBanner> : null), [answer]);

  /** `meanwhile` is what the list shows until the answer is there; `done` gets the answer. */
  function run(action: () => Promise<DeskAnswer>, { done, meanwhile }: { done?: (answer: DeskAnswer) => void; meanwhile?: () => void } = {}) {
    startTransition(async () => {
      meanwhile?.();
      let result: DeskAnswer;
      try {
        result = await action();
      } catch (error) {
        // Signed out meanwhile: the action sends them to the sign-in page.
        unstable_rethrow(error);
        result = { message: "เชื่อมต่อไม่ได้ ยังไม่ได้บันทึก ลองอีกครั้ง", ok: false };
      }
      startTransition(() => {
        setAnswer(result);
        done?.(result);
      });
    });
  }

  return { banner, pending, run, say: setAnswer };
}
