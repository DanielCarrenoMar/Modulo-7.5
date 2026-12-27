import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "./Button.tsx";
import { ModuleItemIcon } from "./ModuleItemIcon.tsx";

interface FileItemRowProps {
  title: string;
  href?: string;
  linkAriaLabel?: string;
  subtitle?: string;
  showDownload?: boolean;
  isDownloading?: boolean;
  onDownload?: () => void;
  as?: "li" | "div";
  trailing?: ReactNode;
  className?: string;
  style?: CSSProperties;
  dataCourseColor?: string;
}

export function FileItemRow({
  title,
  href,
  linkAriaLabel,
  subtitle,
  showDownload = false,
  isDownloading = false,
  onDownload,
  as = "li",
  trailing,
  className,
  style,
  dataCourseColor,
}: FileItemRowProps) {
  const Container = as;
  const content = (
    <>
      <ModuleItemIcon
        type="File"
        title={title}
        className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{title}</span>
        {subtitle ? (
          <span className="mt-0.5 block truncate text-xs font-normal text-[var(--text-secondary)]">
            {subtitle}
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <Container
      style={style}
      data-course-color={dataCourseColor}
      className={
        className ??
        "flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
      }
    >
      {href ? (
        <Link
          to={href}
          aria-label={linkAriaLabel}
          className="flex min-w-0 flex-1 items-center gap-2.5 font-medium transition hover:text-[var(--brand-secondary)]"
        >
          {content}
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2.5 font-medium">{content}</div>
      )}
      {trailing}
      {showDownload && onDownload ? (
        <Button
          variant="secondary"
          disabled={isDownloading}
          onClick={onDownload}
          className="min-h-7 shrink-0 rounded-lg border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-2.5 py-1 text-[var(--brand-secondary)] hover:border-[var(--brand-secondary)] hover:bg-[var(--brand-secondary-soft)] hover:text-[var(--brand-secondary)] disabled:hover:border-[var(--brand-secondary-border)] disabled:hover:bg-[var(--brand-secondary-soft)] disabled:hover:text-[var(--brand-secondary)]"
        >
          {isDownloading ? "Descargando..." : "Descargar"}
        </Button>
      ) : null}
    </Container>
  );
}
