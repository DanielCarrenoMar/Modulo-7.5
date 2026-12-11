import { UsersThree } from "@phosphor-icons/react";
import { useState } from "react";
import { useCachedImageUrl } from "../../../lib/sync/imageCache.ts";
import { getParticipantInitials } from "../chatUtils.ts";

export function RegisteredInAppBadge() {
  return (
    <span className="shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
      En la app
    </span>
  );
}

function ChatUserAvatar({
  name,
  avatarUrl,
}: {
  name: string;
  avatarUrl?: string | null;
}) {
  const resolvedAvatarUrl = useCachedImageUrl(avatarUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageFailed = Boolean(resolvedAvatarUrl && failedUrl === resolvedAvatarUrl);

  if (resolvedAvatarUrl && !imageFailed) {
    return (
      <img
        src={resolvedAvatarUrl}
        data-original-src={avatarUrl ?? undefined}
        alt={name}
        loading="lazy"
        onError={() => {
          setFailedUrl(resolvedAvatarUrl);
        }}
        className="h-full w-full rounded-full object-cover"
      />
    );
  }

  return <>{getParticipantInitials(name)}</>;
}

export interface ChatUserItemProps {
  name: string;
  avatarUrl?: string | null;
  subtitle: string;
  timestamp?: string;
  isGroup?: boolean;
  isActive?: boolean;
  isUnread?: boolean;
  registeredInApp?: boolean;
  avatarSize?: "md" | "lg";
  onClick: () => void;
}

/**
 * Row card for a conversation or contact in the chat selector sidebar.
 */
export function ChatUserItem({
  name,
  avatarUrl,
  subtitle,
  timestamp,
  isGroup = false,
  isActive = false,
  isUnread = false,
  registeredInApp = false,
  avatarSize = "lg",
  onClick,
}: ChatUserItemProps) {
  const sizeClass = avatarSize === "md" ? "h-11 w-11" : "h-12 w-12";
  const avatarBgClass = isActive
    ? "bg-white/20 text-[var(--brand-primary-fg)]"
    : avatarSize === "md"
      ? "bg-[var(--surface-elevated)] text-[var(--text-secondary)]"
      : "bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]";

  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onClick}
        aria-current={isActive ? "page" : undefined}
        className={`flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
          isActive
            ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] shadow-xs"
            : "hover:bg-[var(--surface-elevated)]"
        }`}
      >
        <div
          className={`flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold ${avatarBgClass}`}
        >
          {isGroup ? (
            <UsersThree aria-hidden="true" className="h-5 w-5" weight="bold" />
          ) : (
            <ChatUserAvatar name={name} avatarUrl={avatarUrl} />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <p
                className={`truncate text-sm font-semibold ${
                  isActive ? "text-[var(--brand-primary-fg)]" : "text-[var(--text-primary)]"
                }`}
              >
                {name}
              </p>
              {registeredInApp && !isActive ? <RegisteredInAppBadge /> : null}
            </div>
            {timestamp ? (
              <span
                className={`shrink-0 text-[11px] ${
                  isActive ? "text-[var(--brand-primary-fg)]/80" : "text-[var(--text-secondary)]"
                }`}
              >
                {timestamp}
              </span>
            ) : null}
          </div>

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p
              className={`truncate text-xs ${
                isActive ? "text-[var(--brand-primary-fg)]/85" : "text-[var(--text-secondary)]"
              }`}
            >
              {subtitle}
            </p>
            {isUnread ? (
              <span
                aria-label="No leído"
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  isActive ? "bg-white" : "bg-[var(--brand-primary)]"
                }`}
              />
            ) : null}
          </div>
        </div>
      </button>
    </li>
  );
}
