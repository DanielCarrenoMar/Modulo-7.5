import type { CanvasFile } from "@modulo7/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { useHeaderTitle } from "../../app/layout/AppShell.tsx";
import { createCanvasClient } from "../../lib/canvas/client.ts";
import { canvasQueryKeys } from "../../lib/canvas/queries.ts";
import { getNavigatorOnline } from "../../lib/pwa/connectivity.ts";
import { getStoredFileBlob, getStoredFileById, type StoredFileBlob } from "../../lib/storage/db.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { downloadAndCacheFile } from "../../lib/sync/offlineSync.ts";
import { BackLink } from "../../ui/BackLink.tsx";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { PdfCanvasPreview } from "./component/PdfCanvasPreview.tsx";
import { classifyFileKind, formatBytes, shareOrDownloadBlob } from "./fileHelpers.ts";

interface LoadedFileResource {
  displayName: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob | null;
  objectUrl: string | null;
  quotaExceeded: boolean;
  downloadFailed: boolean;
  downloadErrorDetail?: string;
}

async function fetchFreshFileMetadata(
  token: string,
  courseId: number,
  fileId: number,
): Promise<CanvasFile | null> {
  const client = createCanvasClient(token);
  try {
    return await client.getCourseFile(courseId, fileId);
  } catch {
    try {
      return await client.getFile(fileId);
    } catch {
      return null;
    }
  }
}

function buildResourceFromBlob(
  blob: Blob,
  displayName: string,
  mimeType: string,
  sizeBytes: number,
): LoadedFileResource {
  const kind = classifyFileKind(mimeType, displayName);
  const objectUrl =
    kind === "image" && typeof URL.createObjectURL === "function"
      ? URL.createObjectURL(blob)
      : null;

  return {
    displayName,
    mimeType,
    sizeBytes,
    blob,
    objectUrl,
    quotaExceeded: false,
    downloadFailed: false,
  };
}

function hasFileMetadataChanged(freshMeta: CanvasFile, storedBlob: StoredFileBlob): boolean {
  const updatedAtChanged =
    Boolean(freshMeta.updated_at) &&
    Boolean(storedBlob.updatedAt) &&
    freshMeta.updated_at !== storedBlob.updatedAt;
  const sizeChanged = freshMeta.size > 0 && freshMeta.size !== storedBlob.sizeBytes;
  const nameChanged =
    Boolean(freshMeta.display_name) && freshMeta.display_name !== storedBlob.displayName;
  return updatedAtChanged || sizeChanged || nameChanged;
}

async function revalidateCachedFileInBackground(
  token: string,
  courseId: number,
  fileId: number,
  storedBlob: StoredFileBlob,
  onUpdated: (resource: LoadedFileResource) => void,
): Promise<void> {
  if (!getNavigatorOnline() || !token) {
    return;
  }
  try {
    const freshMeta = await fetchFreshFileMetadata(token, courseId, fileId);
    if (!freshMeta || !hasFileMetadataChanged(freshMeta, storedBlob)) {
      return;
    }
    const downloadResult = await downloadAndCacheFile(token, courseId, freshMeta);
    if (!downloadResult.ok) {
      return;
    }
    const nextResource = buildResourceFromBlob(
      downloadResult.blob,
      freshMeta.display_name,
      downloadResult.contentType,
      freshMeta.size > 0 ? freshMeta.size : downloadResult.blob.size,
    );
    onUpdated(nextResource);
  } catch {
    // Keep the cached file view if background revalidation fails.
  }
}

async function loadFileResource(
  token: string,
  courseId: number,
  fileId: number,
  onBackgroundUpdated?: (resource: LoadedFileResource) => void,
): Promise<LoadedFileResource | null> {
  const [storedBlob, storedFile] = await Promise.all([
    getStoredFileBlob(fileId),
    getStoredFileById(fileId),
  ]);

  if (storedBlob) {
    const displayName = storedFile?.display_name ?? storedBlob.displayName;
    const mimeType = storedFile?.["content-type"] ?? storedBlob.mimeType;

    if (onBackgroundUpdated && getNavigatorOnline() && token) {
      void revalidateCachedFileInBackground(
        token,
        courseId,
        fileId,
        storedBlob,
        onBackgroundUpdated,
      );
    }

    return buildResourceFromBlob(storedBlob.blob, displayName, mimeType, storedBlob.sizeBytes);
  }

  let fileMeta: CanvasFile | null = storedFile;
  if (!fileMeta && getNavigatorOnline() && token) {
    fileMeta = await fetchFreshFileMetadata(token, courseId, fileId);
  }

  if (!fileMeta) {
    return null;
  }

  if (!getNavigatorOnline() || !token) {
    return {
      displayName: fileMeta.display_name,
      mimeType: fileMeta["content-type"],
      sizeBytes: fileMeta.size,
      blob: null,
      objectUrl: null,
      quotaExceeded: false,
      downloadFailed: false,
    };
  }

  const downloadResult = await downloadAndCacheFile(token, courseId, fileMeta);
  if (!downloadResult.ok) {
    return {
      displayName: fileMeta.display_name,
      mimeType: fileMeta["content-type"],
      sizeBytes: fileMeta.size,
      blob: null,
      objectUrl: null,
      quotaExceeded: downloadResult.error === "quota_exceeded",
      downloadFailed: downloadResult.error !== "quota_exceeded",
      downloadErrorDetail: downloadResult.message,
    };
  }

  return buildResourceFromBlob(
    downloadResult.blob,
    fileMeta.display_name,
    downloadResult.contentType,
    fileMeta.size > 0 ? fileMeta.size : downloadResult.blob.size,
  );
}

export function FileViewerPage() {
  const token = usePat() ?? "";
  const queryClient = useQueryClient();
  const params = useParams();
  const courseId = Number(params.courseId);
  const fileId = Number(params.fileId);
  const [shareError, setShareError] = useState<string | null>(null);

  const fileQueryKey = ["offline", "file-viewer", courseId, fileId, token] as const;

  const fileQuery = useQuery({
    queryKey: fileQueryKey,
    queryFn: async () => {
      const resource = await loadFileResource(token, courseId, fileId, (updatedResource) => {
        queryClient.setQueryData(fileQueryKey, updatedResource);
        void queryClient.invalidateQueries({
          queryKey: canvasQueryKeys.courseCachedFileIds(courseId),
        });
        void queryClient.invalidateQueries({ queryKey: canvasQueryKeys.storageUsage() });
      });
      if (resource?.blob) {
        void queryClient.invalidateQueries({
          queryKey: canvasQueryKeys.courseCachedFileIds(courseId),
        });
        void queryClient.invalidateQueries({ queryKey: canvasQueryKeys.storageUsage() });
      }
      return resource;
    },
    gcTime: 0,
    staleTime: 0,
  });

  const resource = fileQuery.data;
  const objectUrl = resource?.objectUrl ?? null;

  useEffect(() => {
    return () => {
      if (objectUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [objectUrl]);

  const fileKind = resource ? classifyFileKind(resource.mimeType, resource.displayName) : null;
  useHeaderTitle(fileKind === "pdf" ? undefined : resource?.displayName);

  async function handleShareOrOpen() {
    if (!resource?.blob) {
      return;
    }
    setShareError(null);
    try {
      await shareOrDownloadBlob(resource.blob, resource.displayName, resource.mimeType);
    } catch {
      setShareError("No se pudo abrir ni compartir el archivo.");
    }
  }

  return (
    <section className="space-y-4">
      <BackLink to={`/courses/${courseId}`} label="Volver al curso" />

      {fileQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando archivo...</p>
      ) : !resource ? (
        <EmptyState title="No se encontró este archivo" />
      ) : resource.quotaExceeded ? (
        <Card className="space-y-2 border-[var(--danger-border)] bg-[var(--danger-soft)]">
          <div role="alert" className="space-y-2">
            <p className="text-sm font-semibold text-[var(--danger)]">
              Espacio insuficiente en el dispositivo
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              No se pudo guardar el archivo offline por límite de cuota. Puedes liberar espacio en
              Ajustes.
            </p>
          </div>
        </Card>
      ) : !resource.blob && resource.downloadFailed ? (
        <Card className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {resource.displayName}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              No se pudo descargar el archivo desde Módulo 7.
              {resource.downloadErrorDetail ? ` (${resource.downloadErrorDetail})` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void fileQuery.refetch();
            }}
            className="w-full rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
          >
            Reintentar descarga
          </button>
        </Card>
      ) : !resource.blob ? (
        <EmptyState
          title="Archivo no disponible sin conexión"
          description="Conéctate a internet para descargar este archivo y consultarlo offline."
        />
      ) : (
        <div className="space-y-4">
          {fileKind === "pdf" ? (
            <PdfCanvasPreview blob={resource.blob} displayName={resource.displayName} />
          ) : null}

          {fileKind === "image" && resource.objectUrl ? (
            <section
              aria-label={`Visor de imagen: ${resource.displayName}`}
              className="space-y-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-4 shadow-xs"
            >
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {resource.displayName}
              </p>
              <img
                src={resource.objectUrl}
                alt={resource.displayName}
                className="mx-auto max-h-[65vh] w-auto rounded-xl object-contain"
              />
            </section>
          ) : null}

          {fileKind === "shareable" ? (
            <Card className="space-y-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  {resource.displayName}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {formatBytes(resource.sizeBytes)} • Disponible sin conexión
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void handleShareOrOpen();
                }}
                className="w-full rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
              >
                Abrir / Compartir
              </button>
              {shareError ? (
                <p role="alert" className="text-xs text-[var(--danger)]">
                  {shareError}
                </p>
              ) : null}
            </Card>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  void handleShareOrOpen();
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
              >
                Abrir / Compartir
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
