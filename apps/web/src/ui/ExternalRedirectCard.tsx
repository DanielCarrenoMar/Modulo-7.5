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
    <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900/60 dark:bg-sky-950/30">
      <p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">{description}</p>
      <a
        href={safeUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 inline-flex items-center rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-700"
      >
        {actionLabel}
      </a>
    </div>
  );
}
