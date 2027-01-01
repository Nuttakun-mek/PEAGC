"use client";

import { withdrawEntry } from "@/app/apply/entry/[token]/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { buttonClass } from "@/components/ui/styles";

import { ProblemNotice } from "./problem-notice";
import { useEntryAction } from "./use-entry-action";

export function EntryWithdrawForm({ token }: { token: string }) {
  const { pending, problem, send } = useEntryAction(withdrawEntry);
  return (
    <form
      onSubmit={(press) => {
        press.preventDefault();
        send(token);
      }}
    >
      <ProblemNotice problem={problem} />
      <ConfirmSubmitButton
        className={`${buttonClass("danger")} w-full sm:w-auto`}
        confirmLabel="ถอนใบสมัคร"
        disabled={pending}
        message="ถอนแล้วที่นั่งของคุณจะว่างให้คนอื่นทันที ถ้าเปลี่ยนใจต้องสมัครใหม่"
        title="ถอนใบสมัครนี้"
      >
        {pending ? "กำลังถอน…" : "ถอนใบสมัคร"}
      </ConfirmSubmitButton>
    </form>
  );
}
