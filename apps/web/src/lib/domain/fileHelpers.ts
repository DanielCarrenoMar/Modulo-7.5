import { classifyModuleItem, type CanvasFile, type CanvasModule } from "@modulo7/shared";

export type FileViewerKind = "pdf" | "image" | "document" | "shareable";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);
const INLINE_DOC_EXTENSIONS = new Set([
  "docx",
  "xlsx",
  "csv",
  "txt",
  "md",
  "markdown",
  "htm",
  "html",
  "rtf",
  "tif",
  "tiff",
  "mp4",
]);
const ARRAY_BUFFER_FILE_TYPES = new Set([
  "docx",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "xlsx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "tif",
  "tiff",
  "image/tif",
  "image/tiff",
]);
const TEXT_FILE_TYPES = new Set([
  "txt",
  "text/plain",
  "csv",
  "text/csv",
  "md",
  "markdown",
  "text/markdown",
  "text/x-markdown",
  "rtf",
  "application/rtf",
  "text/rtf",
]);
const DATA_URL_FILE_TYPES = new Set([
  "pdf",
  "application/pdf",
  "htm",
  "html",
  "text/htm",
  "text/html",
]);

export function getFileExtension(filename: string): string {
  const cleanName = filename.trim().split(/[?#]/)[0] ?? "";
  const dotIndex = cleanName.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === cleanName.length - 1) {
    return "";
  }
  return cleanName.slice(dotIndex + 1).toLowerCase();
}

/**
 * Ensures a displayed file title includes its extension from Canvas file metadata
 * without duplicating it when already present.
 */
export function formatFileTitleWithExtension(
  title: string,
  file?: Pick<CanvasFile, "filename" | "display_name">,
): string {
  const trimmedTitle = title.trim();
  if (!file) {
    return trimmedTitle;
  }

  const ext = getFileExtension(file.filename) || getFileExtension(file.display_name);
  if (!trimmedTitle) {
    return file.display_name.trim() || file.filename.trim();
  }
  if (!ext || trimmedTitle.toLowerCase().endsWith(`.${ext}`)) {
    return trimmedTitle;
  }
  return `${trimmedTitle}.${ext}`;
}

export function resolveDocViewerFileType(mimeType: string, filename: string): string {
  const ext = getFileExtension(filename);
  if (ext) {
    return ext === "markdown" ? "md" : ext;
  }

  const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalizedMime && normalizedMime !== "application/octet-stream") {
    return normalizedMime;
  }

  return "unknown";
}

export function classifyFileKind(mimeType: string, filename: string): FileViewerKind {
  const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  const ext = getFileExtension(filename);

  if (normalizedMime === "application/pdf" || ext === "pdf") {
    return "pdf";
  }

  if (
    (normalizedMime.startsWith("image/") &&
      normalizedMime !== "image/tiff" &&
      normalizedMime !== "image/tif") ||
    IMAGE_EXTENSIONS.has(ext)
  ) {
    return "image";
  }

  if (
    INLINE_DOC_EXTENSIONS.has(ext) ||
    ARRAY_BUFFER_FILE_TYPES.has(normalizedMime) ||
    TEXT_FILE_TYPES.has(normalizedMime) ||
    DATA_URL_FILE_TYPES.has(normalizedMime) ||
    normalizedMime === "video/mp4"
  ) {
    return "document";
  }

  return "shareable";
}

export function safeCreateObjectUrl(blob: Blob): string | null {
  if (typeof URL.createObjectURL !== "function") {
    return null;
  }
  try {
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

async function readBlobAsDataUrl(blob: Blob, mimeType: string): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const type = mimeType || blob.type || "application/octet-stream";
  return `data:${type};base64,${btoa(binary)}`;
}

export async function readBlobForDocViewer(
  blob: Blob,
  fileType: string,
  mimeType: string,
  objectUrl: string | null,
): Promise<string | ArrayBuffer | undefined> {
  const normalizedType = fileType.toLowerCase();

  try {
    if (ARRAY_BUFFER_FILE_TYPES.has(normalizedType)) {
      return await blob.arrayBuffer();
    }

    if (TEXT_FILE_TYPES.has(normalizedType)) {
      return await blob.text();
    }

    if (DATA_URL_FILE_TYPES.has(normalizedType)) {
      return await readBlobAsDataUrl(blob, mimeType);
    }
  } catch {
    return objectUrl ?? undefined;
  }

  return objectUrl ?? undefined;
}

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

export function downloadBlob(blob: Blob, displayName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.setAttribute("href", objectUrl);
  anchor.setAttribute("download", displayName);
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

export async function shareOrDownloadBlob(
  blob: Blob,
  displayName: string,
  mimeType: string,
): Promise<void> {
  const shareFile = Reflect.construct(File, [
    [blob],
    displayName,
    { type: mimeType || blob.type || "application/octet-stream" },
  ]) as File;

  const canUseWebShare =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    (typeof navigator.canShare !== "function" || navigator.canShare({ files: [shareFile] }));

  if (canUseWebShare) {
    await navigator.share({
      title: displayName,
      files: [shareFile],
    });
    return;
  }

  downloadBlob(blob, displayName);
}

export interface OrderedCourseFile {
  id: number;
  title?: string;
}

/**
 * Returns the deduplicated list of course file IDs in the same display order
 * as CourseDetailPage: module items sorted by module/item position, followed by
 * any unlinked course files.
 */
export function getOrderedCourseFiles(
  courseId: number,
  modules: readonly CanvasModule[],
  courseFiles: readonly CanvasFile[],
): OrderedCourseFile[] {
  const ordered: OrderedCourseFile[] = [];
  const seen = new Set<number>();

  const sortedModules = [...modules].sort((a, b) => a.position - b.position);
  for (const courseModule of sortedModules) {
    const sortedItems = [...(courseModule.items ?? [])].sort((a, b) => a.position - b.position);
    for (const item of sortedItems) {
      const action = classifyModuleItem(item, courseId);
      if (action.kind === "in_app_file" && !seen.has(action.fileId)) {
        seen.add(action.fileId);
        ordered.push({ id: action.fileId, title: item.title });
      }
    }
  }

  for (const file of courseFiles) {
    if (!seen.has(file.id)) {
      seen.add(file.id);
      ordered.push({ id: file.id, title: file.display_name });
    }
  }

  return ordered;
}
