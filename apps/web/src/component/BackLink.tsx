import { ArrowLeft } from "@phosphor-icons/react";
import { Link } from "react-router";

interface BackLinkProps {
  to: string;
  label: string;
  className?: string;
}

/** Rounded navigation pill with a left arrow icon for returning to a previous view. */
export function BackLink({ to, label, className = "" }: BackLinkProps) {
  return (
    <Link
      to={to}
      className={`inline-flex items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--brand-secondary)] hover:text-[var(--text-primary)] ${className}`}
    >
      <ArrowLeft weight="regular" aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <span>{label}</span>
    </Link>
  );
}
