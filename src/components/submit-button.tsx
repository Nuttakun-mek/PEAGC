"use client";

import { useFormStatus } from "react-dom";

type SubmitButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children" | "type"> & {
  children: React.ReactNode;
  /** Shown while the form is being sent; the button is disabled until the server answers. */
  pendingText?: React.ReactNode;
};

/**
 * Submit button that shows at once that the click was received and cannot be pressed twice while
 * the server is working. Extra props (name, value, aria-*) pass through to the button.
 */
export function SubmitButton({ children, disabled, pendingText = "กำลังบันทึก...", ...props }: SubmitButtonProps) {
  const { pending } = useFormStatus();

  return (
    <button {...props} aria-busy={pending || undefined} disabled={disabled || pending} type="submit">
      {pending ? pendingText : children}
    </button>
  );
}
