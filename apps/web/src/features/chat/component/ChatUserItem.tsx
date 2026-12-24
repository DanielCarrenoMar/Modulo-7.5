import { UserAvatar } from "../../../component/PersonAvatar.tsx";

export function RegisteredInAppBadge() {
  return (
    <span className="shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
      En la app
    </span>
  );
}

export function ChatUserAvatar({
  name,
  avatarUrl,
  isGroup = false,
  className = "h-12 w-12",
}: {
  name: string;
  avatarUrl?: string | null;
  isGroup?: boolean;
  className?: string;
}) {
  return <UserAvatar name={name} avatarUrl={avatarUrl} isGroup={isGroup} className={className} />;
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
  onClick,
}: ChatUserItemProps) {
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
        <ChatUserAvatar name={name} avatarUrl={avatarUrl} isGroup={isGroup} className="h-12 w-12" />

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
