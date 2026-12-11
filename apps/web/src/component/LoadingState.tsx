interface MinimalSpinnerProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SPINNER_SIZE_CLASSES = {
  sm: "h-4 w-4",
  md: "h-6 w-6",
  lg: "h-8 w-8",
} as const;

export function MinimalSpinner({ size = "md", className = "" }: MinimalSpinnerProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`${SPINNER_SIZE_CLASSES[size]} animate-spin text-[var(--brand-primary)] ${className}`.trim()}
      style={{ animationDuration: "0.75s" }}
    >
      <circle cx="12" cy="12" r="9" stroke="var(--surface-border)" strokeWidth="2.25" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface LoadingStateProps {
  label?: string;
  compact?: boolean;
  className?: string;
}

export function LoadingState({ label, compact = false, className = "" }: LoadingStateProps) {
  return (
    <output
      aria-live="polite"
      className={
        compact
          ? `flex items-center justify-center gap-2.5 py-4 text-center ${className}`.trim()
          : `flex flex-col items-center justify-center gap-3 py-10 text-center ${className}`.trim()
      }
    >
      <MinimalSpinner size={compact ? "sm" : "lg"} />
      {label ? (
        <p className="text-xs font-medium tracking-wide text-[var(--text-secondary)]">{label}</p>
      ) : null}
    </output>
  );
}
