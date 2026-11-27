export type FileViewerKind = "pdf" | "image" | "shareable";

export function classifyFileKind(mimeType: string, filename: string): FileViewerKind {
  const normalizedMime = mimeType.toLowerCase();
  const normalizedName = filename.toLowerCase();

  if (normalizedMime === "application/pdf" || normalizedName.endsWith(".pdf")) {
    return "pdf";
  }

  if (
    normalizedMime.startsWith("image/") ||
    /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(normalizedName)
  ) {
    return "image";
  }

  return "shareable";
}

export function formatBytes(bytes: number): string {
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
  return `${megabytes.toFixed(2)} MB`;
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
