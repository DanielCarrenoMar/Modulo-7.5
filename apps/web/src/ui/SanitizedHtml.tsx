import { sanitizeHtml } from "../lib/html/sanitize.ts";

interface SanitizedHtmlProps {
  html: string | null | undefined;
  className?: string;
}

export function SanitizedHtml({ html, className = "" }: SanitizedHtmlProps) {
  const cleanHtml = sanitizeHtml(html);

  return (
    <div
      className={`space-y-2 text-sm leading-relaxed text-[var(--text-primary)] ${className}`}
      dangerouslySetInnerHTML={{ __html: cleanHtml }}
    />
  );
}
