import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger";

const BASE_BUTTON_CLASS =
  "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs leading-none font-semibold transition disabled:cursor-not-allowed disabled:opacity-60";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "border-transparent bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] hover:bg-[var(--brand-primary-hover)]",
  secondary:
    "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--text-primary)] hover:bg-[var(--text-primary)] hover:text-[var(--surface-card)] disabled:hover:border-[var(--surface-border)] disabled:hover:bg-[var(--surface-card)] disabled:hover:text-[var(--text-primary)]",
  danger:
    "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)] hover:brightness-95",
};

export function getButtonClassName(variant: ButtonVariant = "secondary", className = ""): string {
  return `${BASE_BUTTON_CLASS} ${VARIANT_CLASSES[variant]} ${className}`.trim();
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: ReactNode;
  children: ReactNode;
}

/** Shared action button with vertically centered icon and label. */
export function Button({
  variant = "secondary",
  icon,
  children,
  className = "",
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button type={type} className={getButtonClassName(variant, className)} {...rest}>
      {icon ? (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center">
          {icon}
        </span>
      ) : null}
      <span className="inline-flex items-center leading-none">{children}</span>
    </button>
  );
}
