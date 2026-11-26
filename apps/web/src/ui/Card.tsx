import type { ReactNode } from "react";

interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className = "" }: CardProps) {
  return (
    <div
      className={`rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-4 shadow-xs ${className}`}
    >
      {children}
    </div>
  );
}
