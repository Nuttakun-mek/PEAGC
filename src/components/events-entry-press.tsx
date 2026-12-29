"use client";

import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { type ButtonVariant, type ControlSize, buttonClass } from "@/components/ui/styles";

/** A button that does something on this page, without leaving it. With `ask` it asks first, in the app's own dialog. */
export function EventsEntryPress({
  ask,
  children,
  disabled,
  onPress,
  size = "sm",
  variant = "secondary",
}: {
  ask?: { confirm: string; message: string; title?: string; /** default: "primary" for a primary button, else "danger" */ tone?: "danger" | "primary" };
  children: React.ReactNode;
  disabled?: boolean;
  onPress: () => void;
  size?: ControlSize;
  variant?: ButtonVariant;
}) {
  const className = buttonClass(variant, size);
  if (!ask) {
    return (
      <button className={className} disabled={disabled} onClick={onPress} type="button">
        {children}
      </button>
    );
  }
  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        onPress();
      }}
    >
      <ConfirmSubmitButton
        className={className}
        confirmLabel={ask.confirm}
        disabled={disabled}
        message={ask.message}
        title={ask.title ?? `${ask.confirm}?`}
        tone={ask.tone ?? (variant === "primary" ? "primary" : "danger")}
      >
        {children}
      </ConfirmSubmitButton>
    </form>
  );
}
