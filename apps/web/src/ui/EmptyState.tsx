interface EmptyStateProps {
  title: string;
  description?: string;
}

export function EmptyState({ title, description }: EmptyStateProps) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--surface-border)] p-6 text-center">
      <p className="text-sm font-medium text-[var(--text-primary)]">{title}</p>
      {description ? (
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{description}</p>
      ) : null}
    </div>
  );
}
