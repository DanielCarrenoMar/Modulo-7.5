import { FileArrowDown } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import {
  createCanvasRepository,
  type CanvasConversationAttachment,
} from "../../../lib/canvas/canvasRepository.ts";

export type AttachmentKind = "image" | "audio" | "file";

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "avif",
  "bmp",
]);

const AUDIO_EXTENSIONS = new Set([
  "mp3",
  "wav",
  "ogg",
  "m4a",
  "aac",
  "opus",
  "webm",
  "flac",
]);

function extractExtension(rawName: string | undefined): string {
  if (!rawName) {
    return "";
  }
  const withoutQuery = rawName.split(/[?#]/, 1)[0] ?? "";
  const lastDot = withoutQuery.lastIndexOf(".");
  if (lastDot === -1 || lastDot === withoutQuery.length - 1) {
    return "";
  }
  return withoutQuery.slice(lastDot + 1).toLowerCase();
}

export function getAttachmentKind(attachment: CanvasConversationAttachment): AttachmentKind {
  const contentType = (attachment["content-type"] ?? "").toLowerCase();
  if (contentType.startsWith("image/")) {
    return "image";
  }
  if (contentType.startsWith("audio/")) {
    return "audio";
  }

  const ext =
    extractExtension(attachment.filename) ||
    extractExtension(attachment.display_name) ||
    extractExtension(attachment.url);

  if (IMAGE_EXTENSIONS.has(ext)) {
    return "image";
  }
  if (AUDIO_EXTENSIONS.has(ext)) {
    return "audio";
  }
  return "file";
}

function useAttachmentMediaUrl(
  attachment: CanvasConversationAttachment,
  token: string,
  enabled: boolean,
): { mediaUrl: string | null; isLoading: boolean } {
  const isDirectUrl =
    attachment.url.startsWith("blob:") || attachment.url.startsWith("data:");
  const needsFetch = enabled && !isDirectUrl && Boolean(token);
  const [resolved, setResolved] = useState<{ sourceUrl: string; mediaUrl: string } | null>(
    null,
  );

  useEffect(() => {
    if (!needsFetch) {
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;

    async function fetchMedia() {
      try {
        const { blob } = await createCanvasRepository(token).downloadFile(attachment.url);
        if (cancelled) {
          return;
        }
        if (typeof URL.createObjectURL === "function") {
          createdObjectUrl = URL.createObjectURL(blob);
          setResolved({ sourceUrl: attachment.url, mediaUrl: createdObjectUrl });
        } else {
          setResolved({ sourceUrl: attachment.url, mediaUrl: attachment.url });
        }
      } catch {
        if (!cancelled) {
          setResolved({ sourceUrl: attachment.url, mediaUrl: attachment.url });
        }
      }
    }

    void fetchMedia();

    return () => {
      cancelled = true;
      if (createdObjectUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [attachment.url, needsFetch, token]);

  if (!enabled) {
    return { mediaUrl: null, isLoading: false };
  }
  if (isDirectUrl || !token) {
    return { mediaUrl: attachment.url, isLoading: false };
  }

  const isResolved = resolved !== null && resolved.sourceUrl === attachment.url;
  return {
    mediaUrl: isResolved ? resolved.mediaUrl : null,
    isLoading: !isResolved,
  };
}

interface ChatAttachmentItemProps {
  attachment: CanvasConversationAttachment;
  token: string;
  isMine: boolean;
  onDownloadAttachment: (attachment: CanvasConversationAttachment) => void;
  onPreviewImage: (src: string, alt: string, attachment: CanvasConversationAttachment) => void;
}

export function ChatAttachmentItem({
  attachment,
  token,
  isMine,
  onDownloadAttachment,
  onPreviewImage,
}: ChatAttachmentItemProps) {
  const kind = getAttachmentKind(attachment);
  const isMedia = kind === "image" || kind === "audio";
  const { mediaUrl, isLoading } = useAttachmentMediaUrl(attachment, token, isMedia);
  const [mediaError, setMediaError] = useState(false);

  const fileName =
    attachment.display_name || attachment.filename || `Archivo #${attachment.id}`;

  if (kind === "image" && !mediaError) {
    if (isLoading || !mediaUrl) {
      return (
        <div
          aria-label={`Cargando imagen ${fileName}`}
          className={`h-40 w-52 animate-pulse rounded-lg ${
            isMine ? "bg-black/15" : "bg-[var(--surface-elevated)]"
          }`}
        />
      );
    }

    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onPreviewImage(mediaUrl, fileName, attachment);
        }}
        aria-label={`Ampliar imagen ${fileName}`}
        className="block w-full overflow-hidden rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
      >
        <img
          src={mediaUrl}
          alt={fileName}
          onError={() => {
            setMediaError(true);
          }}
          className="max-h-64 w-full cursor-zoom-in rounded-lg object-cover transition hover:opacity-95"
        />
      </button>
    );
  }

  if (kind === "audio" && !mediaError) {
    if (isLoading || !mediaUrl) {
      return (
        <div
          aria-label={`Cargando audio ${fileName}`}
          className={`h-11 w-56 animate-pulse rounded-lg ${
            isMine ? "bg-black/15" : "bg-[var(--surface-elevated)]"
          }`}
        />
      );
    }

    return (
      <div
        className={`flex flex-col gap-1 rounded-lg p-1.5 ${
          isMine
            ? "bg-black/15"
            : "border border-[var(--surface-border)] bg-[var(--surface-elevated)]"
        }`}
      >
        <audio
          controls
          preload="metadata"
          src={mediaUrl}
          aria-label={fileName}
          onError={() => {
            setMediaError(true);
          }}
          className="h-9 w-full min-w-[210px] max-w-full"
        >
          <track kind="captions" />
        </audio>
        <span className="truncate px-1 text-[11px] opacity-80">{fileName}</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onDownloadAttachment(attachment);
      }}
      className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
        isMine
          ? "bg-black/15 hover:bg-black/25"
          : "border border-[var(--surface-border)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)]"
      }`}
    >
      <FileArrowDown aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="truncate">{fileName}</span>
    </button>
  );
}
