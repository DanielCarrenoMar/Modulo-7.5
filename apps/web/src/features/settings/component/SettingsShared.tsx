import { CaretRight, type Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { formatStorageBytes } from "../../../lib/domain/fileHelpers.ts";

export { formatStorageBytes };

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
  icon?: Icon;
  customIcon?: ReactNode;
  colorClassName: string;
}

export function SettingsIconBadge({
  icon: IconComponent,
  customIcon,
  colorClassName,
}: SettingsIconBadgeProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs ${colorClassName}`}
    >
      {customIcon ?? (IconComponent ? <IconComponent weight="regular" className="h-5 w-5" /> : null)}
    </span>
  );
}

interface SettingsNavRowProps {
  to: string;
  icon?: Icon;
  customIcon?: ReactNode;
  iconColorClassName: string;
  title: string;
  subtitle?: string;
  value?: string;
}

export function SettingsNavRow({
  to,
  icon,
  customIcon,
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
      <SettingsIconBadge icon={icon} customIcon={customIcon} colorClassName={iconColorClassName} />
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
