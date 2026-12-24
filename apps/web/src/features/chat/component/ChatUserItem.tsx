import { useState } from "react";
import { useCachedImageUrl } from "../../../lib/sync/imageCache.ts";

const CHAT_AVATAR_BG_CLASSES = [
  "bg-violet-500",
  "bg-amber-500",
  "bg-cyan-500",
  "bg-emerald-500",
  "bg-indigo-500",
  "bg-teal-500",
  "bg-fuchsia-500",
  "bg-blue-500",
  "bg-rose-500",
  "bg-sky-500",
] as const;

const CANVAS_DEFAULT_AVATAR_PATTERN =
  /\/images\/(?:messages\/avatar(?:-[a-z]+)?-\d+|dotted_pic)\.(?:png|jpe?g|gif|webp)(?:$|\?)/i;

function isCanvasDefaultAvatarUrl(url?: string | null): boolean {
  if (!url) {
    return false;
  }
  return CANVAS_DEFAULT_AVATAR_PATTERN.test(url);
}

function getChatAvatarBgClass(seed: string): string {
  const normalized = seed.trim().toLowerCase();
  let hash = 5381;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 33) ^ normalized.charCodeAt(i);
  }
  const index = (hash >>> 0) % CHAT_AVATAR_BG_CLASSES.length;
  return CHAT_AVATAR_BG_CLASSES[index] ?? CHAT_AVATAR_BG_CLASSES[0];
}

function PersonAvatarIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-[68%] w-[68%]">
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5.5 18.25c0-2.6 2.9-4.5 6.5-4.5s6.5 1.9 6.5 4.5c0 .97-.78 1.75-1.75 1.75h-9.5c-.97 0-1.75-.78-1.75-1.75Z" />
    </svg>
  );
}

function GroupAvatarIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-[68%] w-[68%]">
      <circle cx="9.5" cy="9" r="3.2" />
      <path d="M3.5 18.2c0-2.45 2.7-4.2 6-4.2s6 1.75 6 4.2c0 .88-.72 1.6-1.6 1.6H5.1c-.88 0-1.6-.72-1.6-1.6Z" />
      <path d="M13.24 6.88a2.8 2.8 0 1 1-.18 4.52 4.3 4.3 0 0 0 .18-4.52Z" />
      <path d="M15.4 14.35c2.75.25 5.1 1.7 5.1 3.9 0 .85-.7 1.55-1.55 1.55h-2.55c.45-.5.7-1.15.7-1.85 0-1.45-.65-2.7-1.7-3.6Z" />
    </svg>
  );
}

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
  const effectiveAvatarUrl = isGroup || isCanvasDefaultAvatarUrl(avatarUrl) ? null : avatarUrl;
  const resolvedAvatarUrl = useCachedImageUrl(effectiveAvatarUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageFailed = Boolean(resolvedAvatarUrl && failedUrl === resolvedAvatarUrl);
  const bgClass = getChatAvatarBgClass(name);

  if (resolvedAvatarUrl && !imageFailed) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full shadow-xs ${bgClass} ${className}`}
      >
        <img
          src={resolvedAvatarUrl}
          data-original-src={effectiveAvatarUrl ?? undefined}
          alt={name}
          loading="lazy"
          onError={() => {
            setFailedUrl(resolvedAvatarUrl);
          }}
          className="h-full w-full rounded-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      data-chat-avatar-fallback={isGroup ? "group" : "person"}
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full text-white shadow-xs ${bgClass} ${className}`}
    >
      {isGroup ? <GroupAvatarIcon /> : <PersonAvatarIcon />}
    </div>
  );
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
