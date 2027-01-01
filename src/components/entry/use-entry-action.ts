"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";

import { type EntryProblem, entryProblem } from "@/lib/entries/answer";

/**
 * Calls an action of the entrant's page. It answers only when it refuses, so what was typed stays;
 * a success leaves through its own redirect.
 */
export function useEntryAction<Input>(action: (input: Input) => Promise<EntryProblem>) {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<EntryProblem | null>(null);

  function send(input: Input) {
    startTransition(async () => {
      try {
        setProblem(await action(input));
      } catch (error) {
        unstable_rethrow(error);
        setProblem(entryProblem("entry-network"));
      }
    });
  }

  return { pending, problem, send, setProblem };
}
