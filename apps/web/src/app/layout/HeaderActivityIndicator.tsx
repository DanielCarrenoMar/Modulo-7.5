import { formatLastSyncedLabel } from "../../lib/platform/connectivity.ts";
import {
  formatHeaderActivityTitle,
  useActiveHeaderActivity,
} from "../../lib/ui/headerActivity/headerActivityStore.ts";

export interface HeaderStatusSubtitleProps {
  isOnline: boolean;
  lastSyncedAt: string | null;
  subtitleClassName: string;
  isDarkAccentHeader: boolean;
}

export function HeaderStatusSubtitle({
  isOnline,
  lastSyncedAt,
  subtitleClassName,
  isDarkAccentHeader,
}: HeaderStatusSubtitleProps) {
  const activeActivity = useActiveHeaderActivity();
  const lastSyncedLabel = formatLastSyncedLabel(lastSyncedAt);

  if (!isOnline) {
    return (
      <div
        aria-live="polite"
        className={`flex min-w-0 items-center gap-1.5 text-[11px] leading-tight lg:text-xs ${subtitleClassName}`}
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full bg-[var(--danger)]${
            isDarkAccentHeader ? " ring-1 ring-white/70" : ""
          }`}
        />
        <span className="shrink-0 font-medium">Sin conexión</span>
        {lastSyncedLabel ? (
          <span className="min-w-0 truncate">
            <span className="hidden sm:inline">Última sincronización: </span>
            {lastSyncedLabel}
          </span>
        ) : null}
      </div>
    );
  }

  if (!activeActivity) {
    return null;
  }

  const formattedTitle = formatHeaderActivityTitle(activeActivity.title);

  return (
    <div
      aria-live="polite"
      className={`flex min-w-0 items-center gap-2 text-[11px] leading-tight lg:text-xs ${subtitleClassName}`}
    >
      <span className="shrink-0 font-medium">{formattedTitle}</span>
      {activeActivity.detail ? (
        <span className="min-w-0 truncate" title={activeActivity.detail}>
          {activeActivity.detail}
        </span>
      ) : null}
    </div>
  );
}

export interface HeaderActivityProgressBarProps {
  isOnline: boolean;
}

export function HeaderActivityProgressBar({ isOnline }: HeaderActivityProgressBarProps) {
  const activeActivity = useActiveHeaderActivity();

  if (!isOnline || !activeActivity || !activeActivity.showProgress) {
    return null;
  }

  const formattedTitle = formatHeaderActivityTitle(activeActivity.title);
  const ariaLabel = activeActivity.detail
    ? `${formattedTitle} ${activeActivity.detail}`
    : formattedTitle;

  return (
    <progress
      aria-label={ariaLabel}
      max={100}
      value={activeActivity.percent ?? undefined}
      className="absolute inset-x-0 bottom-0 block h-0.5 w-full overflow-hidden bg-[var(--surface-elevated)] [&::-moz-progress-bar]:bg-[var(--brand-primary)] [&::-webkit-progress-bar]:bg-[var(--surface-elevated)] [&::-webkit-progress-value]:bg-[var(--brand-primary)] [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-150"
    />
  );
}
