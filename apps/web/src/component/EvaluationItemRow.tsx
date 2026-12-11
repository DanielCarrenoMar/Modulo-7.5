import { ArrowUpRight } from "@phosphor-icons/react";
import { Link } from "react-router";
import { ModuleItemIcon } from "./ModuleItemIcon.tsx";

interface EvaluationItemRowProps {
  title: string;
  subtitle?: string;
  href?: string;
  externalUrl?: string;
  externalLabel?: string;
}

const EVALUATION_ROW_CLASS =
  "flex items-center justify-between gap-2 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]";

export function EvaluationItemRow({
  title,
  subtitle,
  href,
  externalUrl,
  externalLabel,
}: EvaluationItemRowProps) {
  const inner = (
    <>
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <ModuleItemIcon type="Quiz" title={title} />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{title}</span>
          {subtitle ? (
            <span className="mt-0.5 block truncate text-xs font-normal text-[var(--text-secondary)]">
              {subtitle}
            </span>
          ) : null}
        </span>
      </span>
      {externalUrl ? (
        <ArrowUpRight
          weight="bold"
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 text-[var(--brand-secondary)]"
        />
      ) : (
        <span className="shrink-0 text-xs font-medium text-[var(--brand-secondary)]">
          Evaluación
        </span>
      )}
    </>
  );

  if (externalUrl) {
    return (
      <li>
        <a
          href={externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={externalLabel}
          className={EVALUATION_ROW_CLASS}
        >
          {inner}
        </a>
      </li>
    );
  }

  return (
    <li>
      <Link to={href ?? "#"} className={EVALUATION_ROW_CLASS}>
        {inner}
      </Link>
    </li>
  );
}
