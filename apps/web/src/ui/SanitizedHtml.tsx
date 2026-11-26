import { sanitizeHtml } from "../lib/html/sanitize.ts";

interface SanitizedHtmlProps {
  html: string | null | undefined;
  className?: string;
}

export function SanitizedHtml({ html, className = "" }: SanitizedHtmlProps) {
  const cleanHtml = sanitizeHtml(html);

  return (
    <div
      className={`min-w-0 max-w-full overflow-x-hidden break-words space-y-2 text-sm leading-relaxed text-[var(--text-primary)] [&_a]:break-words [&_a]:text-[var(--brand-secondary)] [&_a]:underline [&_h1]:text-base [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:text-sm [&_h3]:font-semibold [&_img]:block [&_img]:h-auto [&_img]:max-w-none [&_img]:rounded-xl [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_span[data-media-scroll='true']]:block [&_span[data-media-scroll='true']]:w-full [&_span[data-media-scroll='true']]:max-w-full [&_span[data-media-scroll='true']]:overflow-x-auto [&_table]:w-full [&_table]:max-w-full [&_table]:table-fixed [&_td]:break-words [&_th]:break-words [&_ul]:list-disc [&_ul]:pl-5 ${className}`}
      dangerouslySetInnerHTML={{ __html: cleanHtml }}
    />
  );
}
