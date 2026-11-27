import { CaretRight, type Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Link } from "react-router";

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) {
    return `${kilobytes.toFixed(kilobytes >= 100 ? 0 : 1)} KB`;
  }
  const megabytes = kilobytes / 1024;
  if (megabytes < 1024) {
    return `${megabytes.toFixed(megabytes >= 100 ? 1 : 2)} MB`;
  }
  const gigabytes = megabytes / 1024;
  return `${gigabytes.toFixed(2)} GB`;
}

export function formatStorageParts(bytes: number): { value: string; unit: string } {
  const formatted = formatStorageBytes(bytes);
  const [value = "0", unit = "B"] = formatted.split(" ");
  return { value, unit };
}

interface SettingsGroupProps {
  title?: string;
  footer?: string;
  children: ReactNode;
}

export function SettingsGroup({ title, footer, children }: SettingsGroupProps) {
  return (
    <section className="space-y-2">
      <div className="overflow-hidden rounded-2xl border border-[var(--surface-border)]/80 bg-[var(--surface-card)] shadow-xs">
        {title ? (
          <div className="px-4 pt-3.5 pb-1.5">
            <h2 className="text-xs font-semibold tracking-tight text-[var(--brand-secondary)]">
              {title}
            </h2>
          </div>
        ) : null}
        <div className="divide-y divide-[var(--surface-border)]/60">{children}</div>
      </div>
      {footer ? (
        <p className="px-3 text-xs leading-relaxed text-[var(--text-secondary)]">{footer}</p>
      ) : null}
    </section>
  );
}

interface SettingsIconBadgeProps {
  icon: Icon;
  colorClassName: string;
}

export function SettingsIconBadge({ icon: IconComponent, colorClassName }: SettingsIconBadgeProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs ${colorClassName}`}
    >
      <IconComponent weight="fill" className="h-5 w-5" />
    </span>
  );
}

interface SettingsNavRowProps {
  to: string;
  icon: Icon;
  iconColorClassName: string;
  title: string;
  subtitle?: string;
  value?: string;
}

export function SettingsNavRow({
  to,
  icon,
  iconColorClassName,
  title,
  subtitle,
  value,
}: SettingsNavRowProps) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3.5 px-4 py-3 transition hover:bg-[var(--surface-elevated)]/60 active:bg-[var(--surface-elevated)]"
    >
      <SettingsIconBadge icon={icon} colorClassName={iconColorClassName} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">
          {title}
        </span>
        {subtitle ? (
          <span className="block truncate text-xs text-[var(--text-secondary)]">{subtitle}</span>
        ) : null}
      </span>
      {value ? (
        <span className="shrink-0 text-sm font-semibold text-[var(--brand-secondary)]">
          {value}
        </span>
      ) : null}
      <CaretRight
        weight="bold"
        aria-hidden="true"
        className="h-4 w-4 shrink-0 text-[var(--text-secondary)]/70"
      />
    </Link>
  );
}
