import type { CanvasCourseUser } from "@modulo7/shared";
import { useState } from "react";
import { useCachedImageUrl } from "../../../lib/sync/imageCache.ts";

function getPersonInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0 && !part.endsWith("."));
  if (parts.length === 0) {
    return "?";
  }
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${second}`.toUpperCase() || "?";
}

export function PersonAvatar({ person }: { person: CanvasCourseUser }) {
  const resolvedAvatarUrl = useCachedImageUrl(person.avatar_url);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageFailed = Boolean(resolvedAvatarUrl && failedUrl === resolvedAvatarUrl);

  if (resolvedAvatarUrl && !imageFailed) {
    return (
      <img
        src={resolvedAvatarUrl}
        data-original-src={person.avatar_url ?? undefined}
        alt={person.name}
        loading="lazy"
        onError={() => {
          setFailedUrl(resolvedAvatarUrl);
        }}
        className="h-9 w-9 shrink-0 rounded-full border border-[var(--surface-border)] object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--surface-border)] bg-[var(--surface-elevated)] text-xs font-semibold text-[var(--text-secondary)]"
    >
      {getPersonInitials(person.name)}
    </span>
  );
}
