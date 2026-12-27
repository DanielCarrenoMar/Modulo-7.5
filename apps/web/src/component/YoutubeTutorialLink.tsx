import { YoutubeLogo } from "@phosphor-icons/react";

function ExternalIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path
        d="M11 3h6v6M17 3l-8 8M8 5H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface YoutubeTutorialLinkProps {
  href: string;
  label?: string;
}

export function YoutubeTutorialLink({
  href,
  label = "Ver tutorial en YouTube",
}: YoutubeTutorialLinkProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[#FF0000]/40 hover:bg-[#FF0000]/5"
    >
      <span className="flex items-center gap-2">
        <YoutubeLogo
          size={18}
          weight="regular"
          className="shrink-0 text-[#FF0000]"
          aria-hidden="true"
        />
        <span>{label}</span>
      </span>
      <ExternalIcon />
    </a>
  );
}
