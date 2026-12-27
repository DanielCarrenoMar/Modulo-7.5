import type { ReactNode } from "react";

interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className = "" }: CardProps) {
  return (
    <div
      className={`rounded-xl bg-[var(--surface-card)] p-3 shadow-xs ${className}`}
    >
      {children}
    </div>
  );
}
