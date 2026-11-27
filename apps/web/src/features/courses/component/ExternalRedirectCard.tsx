import { sanitizeExternalUrl } from "@modulo7/shared";

interface ExternalRedirectCardProps {
  title: string;
  description: string;
  url: string;
  actionLabel: string;
}

export function ExternalRedirectCard({
  title,
  description,
  url,
  actionLabel,
}: ExternalRedirectCardProps) {
  const safeUrl = sanitizeExternalUrl(url);

  return (
    <div className="rounded-2xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] p-4">
      <p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">{description}</p>
      <a
        href={safeUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 inline-flex items-center rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
      >
        {actionLabel}
      </a>
    </div>
  );
}
