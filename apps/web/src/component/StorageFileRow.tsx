import { sanitizeExternalUrl } from "@modulo7/shared";
import { File, FilePdf, FileText, Image } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { formatStorageBytes, getFileExtension } from "../lib/domain/fileHelpers.ts";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);
const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "csv",
  "doc",
  "docx",
  "rtf",
  "odt",
  "json",
]);

function renderFileTypeIcon(name: string, mimeType?: string, kind?: "file" | "image") {
  const mime = (mimeType ?? "").toLowerCase();
  const ext = getFileExtension(name);

  if (kind === "image" || mime.startsWith("image/") || IMAGE_EXTENSIONS.has(ext)) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
      >
        <Image weight="fill" className="h-4 w-4" />
      </span>
    );
  }
  if (mime.includes("pdf") || ext === "pdf") {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400"
      >
        <FilePdf weight="fill" className="h-4 w-4" />
      </span>
    );
  }
  if (
    mime.includes("text") ||
    mime.includes("word") ||
    mime.includes("document") ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400"
      >
        <FileText weight="fill" className="h-4 w-4" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400"
    >
      <File weight="fill" className="h-4 w-4" />
    </span>
  );
}

interface StorageFileRowProps {
  name: string;
  mimeType?: string;
  kind?: "file" | "image";
  sizeBytes?: number | null;
  subtitle?: string;
  sizePosition?: "subtitle" | "trailing";
  href?: string;
  as?: "li" | "div";
  trailing?: ReactNode;
  className?: string;
  titleClassName?: string;
}

/**
 * Fila unificada de archivo (estilo Ajustes) con ícono de tipo, título/extensión y peso.
 */
export function StorageFileRow({
  name,
  mimeType,
  kind,
  sizeBytes,
  subtitle,
  sizePosition = "subtitle",
  href,
  as = "li",
  trailing,
  className,
  titleClassName,
}: StorageFileRowProps) {
  const Container = as;
  const formattedSize =
    typeof sizeBytes === "number" && Number.isFinite(sizeBytes)
      ? formatStorageBytes(sizeBytes)
      : null;

  const secondaryParts =
    sizePosition === "subtitle"
      ? [subtitle, formattedSize].filter((part): part is string => Boolean(part))
      : subtitle
        ? [subtitle]
        : [];

  const trimmedHref = href?.trim() ?? "";
  const isRelativePath = trimmedHref.startsWith("/") && !trimmedHref.startsWith("//");
  const safeHref = trimmedHref ? sanitizeExternalUrl(trimmedHref, "") : null;
  const resolvedHref = isRelativePath
    ? trimmedHref
    : /^https?:\/\//i.test(trimmedHref) && safeHref
      ? safeHref
      : null;

  return (
    <Container className={className ?? "flex items-center justify-between gap-2.5 py-2"}>
      {renderFileTypeIcon(name, mimeType, kind)}
      <div className="min-w-0 flex-1">
        {resolvedHref ? (
          <a
            href={resolvedHref}
            target="_blank"
            rel="noopener noreferrer"
            className={
              titleClassName ??
              "block truncate text-xs font-semibold text-[var(--brand-secondary)] underline"
            }
          >
            {name}
          </a>
        ) : (
          <p
            className={
              titleClassName ?? "truncate text-xs font-semibold text-[var(--text-primary)]"
            }
          >
            {name}
          </p>
        )}
        {secondaryParts.length > 0 ? (
          <p
            className={
              sizePosition === "subtitle" && !subtitle
                ? "text-[11px] font-medium text-[var(--brand-secondary)]"
                : "flex min-w-0 items-center gap-2 text-xs text-[var(--text-secondary)]"
            }
          >
            {secondaryParts.map((part, index) => (
              <span
                key={`${index}-${part}`}
                className={index === 0 ? "min-w-0 truncate" : "shrink-0 tabular-nums"}
              >
                {part}
              </span>
            ))}
          </p>
        ) : null}
      </div>
      {sizePosition === "trailing" && formattedSize ? (
        <span className="shrink-0 text-xs font-semibold text-[var(--brand-secondary)]">
          {formattedSize}
        </span>
      ) : null}
      {trailing}
    </Container>
  );
}
