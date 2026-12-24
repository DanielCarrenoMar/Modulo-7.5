import {
  CalendarPlus,
  Code,
  EyeSlash,
  FilePlus,
  Link as LinkIcon,
  PaperPlaneTilt,
  Paperclip,
  Quotes,
  Smiley,
  TextB,
  TextItalic,
  TextStrikethrough,
  X,
} from "@phosphor-icons/react";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { applyMarkdownFormat, type MarkdownToolbarAction } from "../../../lib/domain/chatUtils.ts";

const LazyEmojiPicker = lazy(() =>
  import("./EmojiPicker.tsx").then((mod) => ({ default: mod.EmojiPicker })),
);

export interface ReplyDraft {
  messageId: number;
  authorName: string;
  preview: string;
}

export interface PendingAttachmentItem {
  localId: string;
  name: string;
  size: number;
  status: "uploading" | "ready" | "error";
  fileId?: number;
  previewUrl?: string;
}

const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
};

const GENERIC_CLIPBOARD_IMAGE_NAME = /^(image|blob)(\.[a-z0-9]+)?$/i;

function normalizePastedImageFile(file: File, index: number): File {
  const trimmedName = file.name?.trim() ?? "";
  if (trimmedName.length > 0 && !GENERIC_CLIPBOARD_IMAGE_NAME.test(trimmedName)) {
    return file;
  }
  const mime = (file.type || "image/png").toLowerCase();
  const ext = IMAGE_MIME_EXTENSIONS[mime] ?? "png";
  const uniqueToken = Math.random().toString(36).slice(2, 6);
  const suffix = index > 0 ? `-${index + 1}` : "";
  return new File([file], `imagen-${Date.now()}-${uniqueToken}${suffix}.${ext}`, {
    type: file.type || "image/png",
  });
}

function extractPastedImages(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) {
    return [];
  }
  const images: File[] = [];
  if (clipboardData.items && clipboardData.items.length > 0) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          images.push(normalizePastedImageFile(file, images.length));
        }
      }
    }
  }
  if (images.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
    for (const file of Array.from(clipboardData.files)) {
      if (file.type.startsWith("image/")) {
        images.push(normalizePastedImageFile(file, images.length));
      }
    }
  }
  return images;
}

interface ChatComposerProps {
  text: string;
  onTextChange: (value: string) => void;
  isSending: boolean;
  replyDraft: ReplyDraft | null;
  onClearReply: () => void;
  pendingAttachments: readonly PendingAttachmentItem[];
  onRemoveAttachment: (localId: string) => void;
  onSelectFiles: (files: FileList | File[]) => void;
  onOpenShareCalendar: () => void;
  onSubmit: (event?: FormEvent<HTMLFormElement>) => void;
}

export function ChatComposer({
  text,
  onTextChange,
  isSending,
  replyDraft,
  onClearReply,
  pendingAttachments,
  onRemoveAttachment,
  onSelectFiles,
  onOpenShareCalendar,
  onSubmit,
}: ChatComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onSelectFilesRef = useRef(onSelectFiles);
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);

  useEffect(() => {
    onSelectFilesRef.current = onSelectFiles;
  }, [onSelectFiles]);

  useEffect(() => {
    function handleDocumentPaste(event: globalThis.ClipboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const images = extractPastedImages(event.clipboardData);
      if (images.length === 0) {
        return;
      }
      event.preventDefault();
      onSelectFilesRef.current(images);
      textareaRef.current?.focus();
    }

    document.addEventListener("paste", handleDocumentPaste);
    return () => {
      document.removeEventListener("paste", handleDocumentPaste);
    };
  }, []);

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const images = extractPastedImages(event.clipboardData);
    if (images.length === 0) {
      return;
    }
    const plainText = event.clipboardData?.getData("text/plain") ?? "";
    if (!plainText) {
      event.preventDefault();
    }
    onSelectFiles(images);
  }

  const hasUploading = pendingAttachments.some((a) => a.status === "uploading");
  const hasReadyAttachment = pendingAttachments.some((a) => a.status === "ready");
  const canSend = !isSending && !hasUploading && (text.trim().length > 0 || hasReadyAttachment);

  function resizeTextarea(el: HTMLTextAreaElement | null) {
    if (!el) {
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (canSend) {
        onSubmit();
      }
    }
  }

  function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const nextText = `${text.slice(0, start)}${emoji}${text.slice(end)}`;
    onTextChange(nextText);
    setShowEmojiPicker(false);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        const cursor = start + emoji.length;
        el.setSelectionRange(cursor, cursor);
      }
    });
  }

  function handleFormat(action: MarkdownToolbarAction) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const result = applyMarkdownFormat(text, start, end, action);
    onTextChange(result.nextText);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(result.nextSelectionStart, result.nextSelectionEnd);
      }
    });
  }

  return (
    <div className="relative min-w-0 shrink-0 border-t border-[var(--surface-border)]/70 bg-[var(--surface-card)] px-2.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] lg:pb-2.5">
      {/* Reply banner (EmbeddedMessage draft) */}
      {replyDraft ? (
        <div className="mb-2 flex min-w-0 items-center justify-between gap-2 rounded-xl border-l-3 border-[var(--brand-primary)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs">
          <div className="min-w-0">
            <p className="truncate font-bold text-[var(--brand-primary)]">
              Respondiendo a {replyDraft.authorName}
            </p>
            <p className="truncate text-[var(--text-secondary)]">
              {replyDraft.preview || "Mensaje"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClearReply}
            aria-label="Cancelar respuesta"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" weight="bold" />
          </button>
        </div>
      ) : null}

      {/* Pending file attachments */}
      {pendingAttachments.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {pendingAttachments.map((att) => (
            <span
              key={att.localId}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2 py-1 text-xs text-[var(--text-primary)]"
            >
              {att.previewUrl ? (
                <img
                  src={att.previewUrl}
                  alt={att.name}
                  className="h-8 w-8 shrink-0 rounded object-cover"
                />
              ) : null}
              <span className="max-w-44 truncate font-medium">{att.name}</span>
              <span className="text-[10px] text-[var(--text-secondary)]">
                {att.status === "uploading"
                  ? "Subiendo..."
                  : att.status === "error"
                    ? "Error"
                    : "Listo"}
              </span>
              <button
                type="button"
                onClick={() => {
                  onRemoveAttachment(att.localId);
                }}
                aria-label={`Quitar ${att.name}`}
                className="rounded-full p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X aria-hidden="true" className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {/* Markdown quick formatting toolbar */}
      {showFormatBar ? (
        <div
          role="toolbar"
          aria-label="Formato de mensaje"
          className="mb-2 flex flex-wrap items-center gap-1 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] px-2 py-1"
        >
          <button
            type="button"
            onClick={() => {
              handleFormat("bold");
            }}
            aria-label="Negrita"
            title="Negrita (**texto**)"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <TextB aria-hidden="true" className="h-4 w-4" weight="bold" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleFormat("italic");
            }}
            aria-label="Cursiva"
            title="Cursiva (_texto_)"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <TextItalic aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleFormat("strike");
            }}
            aria-label="Tachado"
            title="Tachado (~~texto~~)"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <TextStrikethrough aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleFormat("code");
            }}
            aria-label="Código"
            title="Código (`código`)"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <Code aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleFormat("quote");
            }}
            aria-label="Cita"
            title="Cita (> texto)"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <Quotes aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleFormat("link");
            }}
            aria-label="Enlace"
            title="Enlace ([texto](url))"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <LinkIcon aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleFormat("spoiler");
            }}
            aria-label="Spoiler"
            title="Spoiler (||texto||)"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <EyeSlash aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {/* Emoji popover */}
      {showEmojiPicker ? (
        <Suspense
          fallback={
            <dialog
              open
              aria-label="Selector de emojis"
              className="Menu SymbolMenu bubble menu-container right bottom absolute right-0 bottom-full left-auto z-30 m-0 mb-2 flex h-[390px] w-[352px] max-w-[calc(100vw-1.5rem)] items-center justify-center rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] text-xs text-[var(--text-secondary)] shadow-xl"
            >
              Cargando emojis...
            </dialog>
          }
        >
          <LazyEmojiPicker onSelectEmoji={insertEmoji} />
        </Suspense>
      ) : null}

      {/* Unified AttachMenu popover */}
      {showAttachMenu ? (
        <div
          role="menu"
          aria-label="Menú de adjuntos"
          className="AttachMenu--menu absolute bottom-full left-2 z-30 mb-2 w-56 overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-1.5 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setShowAttachMenu(false);
              onOpenShareCalendar();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-elevated)]"
          >
            <CalendarPlus aria-hidden="true" className="h-4 w-4 text-[var(--brand-primary)]" />
            Compartir calendario
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setShowAttachMenu(false);
              fileInputRef.current?.click();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-elevated)]"
          >
            <FilePlus aria-hidden="true" className="h-4 w-4 text-[var(--brand-secondary)]" />
            Adjuntar archivo
          </button>
        </div>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onSelectFiles(e.target.files);
            e.target.value = "";
          }
        }}
      />

      {/* Telegram-style composer row */}
      <form
        onSubmit={(e) => {
          onSubmit(e);
        }}
        className="flex min-w-0 items-end gap-1.5 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-bg)] px-2 py-1.5"
      >
        <button
          type="button"
          onClick={() => {
            setShowAttachMenu((prev) => !prev);
            setShowEmojiPicker(false);
          }}
          aria-label="Adjuntar"
          title="Adjuntar calendario o archivo"
          aria-expanded={showAttachMenu}
          className={`AttachMenu--button inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
            showAttachMenu
              ? "bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Paperclip aria-hidden="true" className="h-5 w-5" />
        </button>

        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={(e) => {
            onTextChange(e.target.value);
            resizeTextarea(e.currentTarget);
          }}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder="Escribe un mensaje..."
          className="max-h-36 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-sm leading-5 text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]"
        />

        <button
          type="button"
          onClick={() => {
            setShowFormatBar((prev) => !prev);
          }}
          aria-label="Formato de texto"
          title="Formato Markdown"
          aria-pressed={showFormatBar}
          className={`inline-flex h-9 shrink-0 items-center justify-center rounded-full px-2 text-xs font-bold transition ${
            showFormatBar
              ? "bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          }`}
        >
          Aa
        </button>

        <button
          type="button"
          onClick={() => {
            setShowEmojiPicker((prev) => !prev);
            setShowAttachMenu(false);
          }}
          aria-label="Emojis"
          title="Insertar emoji"
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
            showEmojiPicker
              ? "bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Smiley aria-hidden="true" className="h-5 w-5" />
        </button>

        <button
          type="submit"
          disabled={!canSend}
          aria-label="Enviar"
          title="Enviar"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-45"
        >
          <PaperPlaneTilt aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
        </button>
      </form>
    </div>
  );
}
