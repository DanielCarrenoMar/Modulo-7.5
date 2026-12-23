import type { CanvasFile } from "@modulo7/shared";
import { CaretLeft, CaretRight, DownloadSimple } from "@phosphor-icons/react";
import { Component, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { type HeaderMenuAction } from "../../app/layout/AppShell.tsx";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { createCanvasRepository } from "../../lib/canvas/canvasRepository.ts";
import {
  invalidateCourseCachedFileIds,
  useCourseDetail,
  useCourseFiles,
  useCourseModules,
  useUserColors,
} from "../../lib/canvas/canvasService.ts";
import { invalidateStorageUsage } from "../../lib/canvas/storageService.ts";
import { useFileViewerResource } from "./filesService.ts";
import { isChunkLoadError, lazyWithChunkRecovery } from "../../lib/platform/chunkRecovery.ts";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import { getStoredFileBlob, getStoredFileById, type StoredFileBlob } from "../../lib/sync/db.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import {
  useAutoDownloadLimitMb,
  useCourseColorsPreference,
} from "../../lib/ui/preferences/preferencesStore.ts";
import {
  clearActiveDocument,
  setActiveDocument,
  setActiveDocumentPdfPage,
} from "../../lib/mcp/activeDocumentStore.ts";
import { resolveCourseColor } from "../../lib/domain/courseVisuals.ts";
import { recordRecentFilePreference } from "../../lib/ui/preferences/preferencesService.ts";
import { downloadAndCacheFile } from "../../lib/sync/fileSync.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { Card } from "../../component/Card.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";

const LazyDocumentFileViewer = lazyWithChunkRecovery(async () => {
  const module = await import("./component/DocumentFileViewer.tsx");
  return { default: module.DocumentFileViewer };
});

interface DocumentViewerErrorBoundaryProps {
  children: ReactNode;
  onShareOrOpen?: () => void;
}

interface DocumentViewerErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
}

class DocumentViewerErrorBoundary extends Component<
  DocumentViewerErrorBoundaryProps,
  DocumentViewerErrorBoundaryState
> {
  override state: DocumentViewerErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
  };

  static getDerivedStateFromError(error: unknown): DocumentViewerErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: isChunkLoadError(error),
    };
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <Card className="space-y-3 border-[var(--danger-border)] bg-[var(--danger-soft)]">
        <div role="alert" className="space-y-1">
          <p className="text-sm font-semibold text-[var(--danger)]">
            No se pudo cargar el visor de documentos
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {this.state.isChunkError
              ? "Hay una actualización pendiente o el visor no está disponible sin conexión. Recarga la aplicación o ábrelo externamente."
              : "Ocurrió un error al inicializar el visor. Puedes recargar la aplicación o abrir el archivo externamente."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              window.location.reload();
            }}
            className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
          >
            Recargar aplicación
          </button>
          {this.props.onShareOrOpen ? (
            <button
              type="button"
              onClick={this.props.onShareOrOpen}
              className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
            >
              Abrir / Compartir
            </button>
          ) : null}
        </div>
      </Card>
    );
  }
}
import {
  classifyFileKind,
  downloadBlob,
  getOrderedCourseFiles,
  readBlobForDocViewer,
  resolveDocViewerFileType,
  safeCreateObjectUrl,
  shareOrDownloadBlob,
} from "../../lib/domain/fileHelpers.ts";
import { StorageFileRow } from "../../component/StorageFileRow.tsx";

const BYTES_PER_MEGABYTE = 1024 * 1024;

interface LoadedFileResource {
  displayName: string;
  mimeType: string;
  fileType: string;
  sizeBytes: number;
  updatedAt?: string;
  blob: Blob | null;
  objectUrl: string | null;
  fileData?: string | ArrayBuffer;
  quotaExceeded: boolean;
  downloadFailed: boolean;
  downloadErrorDetail?: string;
  requiresManualDownload?: boolean;
  fileMeta?: CanvasFile;
}

async function fetchFreshFileMetadata(
  token: string,
  courseId: number,
  fileId: number,
): Promise<CanvasFile | null> {
  const client = createCanvasRepository(token);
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

async function buildResourceFromBlob(
  blob: Blob,
  displayName: string,
  mimeType: string,
  sizeBytes: number,
  updatedAt?: string,
): Promise<LoadedFileResource> {
  const fileType = resolveDocViewerFileType(mimeType, displayName);
  const objectUrl = safeCreateObjectUrl(blob);
  const kind = classifyFileKind(mimeType, displayName);
  const fileData =
    kind === "shareable"
      ? undefined
      : await readBlobForDocViewer(blob, fileType, mimeType, objectUrl);

  return {
    displayName,
    mimeType,
    fileType,
    sizeBytes,
    updatedAt,
    blob,
    objectUrl,
    fileData,
    quotaExceeded: false,
    downloadFailed: false,
  };
}

function isSameCachedResource(
  previous: LoadedFileResource | null | undefined,
  storedBlob: StoredFileBlob,
  displayName: string,
  mimeType: string,
): previous is LoadedFileResource {
  if (!previous?.blob) {
    return false;
  }
  const updatedAtSame =
    !previous.updatedAt || !storedBlob.updatedAt || previous.updatedAt === storedBlob.updatedAt;
  return (
    updatedAtSame &&
    previous.sizeBytes === storedBlob.sizeBytes &&
    previous.displayName === displayName &&
    previous.mimeType === mimeType
  );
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
    const nextResource = await buildResourceFromBlob(
      downloadResult.blob,
      freshMeta.display_name,
      downloadResult.contentType,
      freshMeta.size > 0 ? freshMeta.size : downloadResult.blob.size,
      freshMeta.updated_at,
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
  autoDownloadLimitBytes: number,
  onBackgroundUpdated?: (resource: LoadedFileResource) => void,
  previousResource?: LoadedFileResource | null,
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

    if (isSameCachedResource(previousResource, storedBlob, displayName, mimeType)) {
      return previousResource;
    }

    return await buildResourceFromBlob(
      storedBlob.blob,
      displayName,
      mimeType,
      storedBlob.sizeBytes,
      storedBlob.updatedAt,
    );
  }

  let fileMeta: CanvasFile | null = storedFile;
  if (!fileMeta && getNavigatorOnline() && token) {
    fileMeta = await fetchFreshFileMetadata(token, courseId, fileId);
  }

  if (!fileMeta) {
    return null;
  }

  const fileType = resolveDocViewerFileType(fileMeta["content-type"], fileMeta.display_name);

  if (!getNavigatorOnline() || !token) {
    return {
      displayName: fileMeta.display_name,
      mimeType: fileMeta["content-type"],
      fileType,
      sizeBytes: fileMeta.size,
      blob: null,
      objectUrl: null,
      quotaExceeded: false,
      downloadFailed: false,
    };
  }

  if (fileMeta.size > autoDownloadLimitBytes) {
    return {
      displayName: fileMeta.display_name,
      mimeType: fileMeta["content-type"],
      fileType,
      sizeBytes: fileMeta.size,
      blob: null,
      objectUrl: null,
      quotaExceeded: false,
      downloadFailed: false,
      requiresManualDownload: true,
      fileMeta,
    };
  }

  const downloadResult = await downloadAndCacheFile(token, courseId, fileMeta);
  if (!downloadResult.ok) {
    return {
      displayName: fileMeta.display_name,
      mimeType: fileMeta["content-type"],
      fileType,
      sizeBytes: fileMeta.size,
      blob: null,
      objectUrl: null,
      quotaExceeded: downloadResult.error === "quota_exceeded",
      downloadFailed: downloadResult.error !== "quota_exceeded",
      downloadErrorDetail: downloadResult.message,
    };
  }

  return await buildResourceFromBlob(
    downloadResult.blob,
    fileMeta.display_name,
    downloadResult.contentType,
    fileMeta.size > 0 ? fileMeta.size : downloadResult.blob.size,
    fileMeta.updated_at,
  );
}

export function FileViewerPage() {
  const token = usePat() ?? "";
  const autoDownloadLimitMb = useAutoDownloadLimitMb();
  const autoDownloadLimitBytes = autoDownloadLimitMb * BYTES_PER_MEGABYTE;
  const navigate = useNavigate();
  const params = useParams();
  const courseId = Number(params.courseId);
  const fileId = Number(params.fileId);
  const [isManualDownloading, setIsManualDownloading] = useState(false);
  const currentResourceKey = `${courseId}:${fileId}`;
  const [manualDownloadResult, setManualDownloadResult] = useState<{
    resourceKey: string;
    quotaExceeded: boolean;
    downloadFailed: boolean;
    errorDetail?: string;
  } | null>(null);
  const activeManualDownloadResult =
    manualDownloadResult?.resourceKey === currentResourceKey ? manualDownloadResult : null;

  const fileQuery = useFileViewerResource<LoadedFileResource>({
    token,
    courseId,
    fileId,
    autoDownloadLimitBytes,
    loadResource: (onProgress, previousResource) =>
      loadFileResource(
        token,
        courseId,
        fileId,
        autoDownloadLimitBytes,
        onProgress,
        previousResource,
      ),
  });

  const courseQuery = useCourseDetail(token, courseId, {
    enabled: Number.isFinite(courseId),
  });
  const modulesQuery = useCourseModules(token, courseId, {
    enabled: Number.isFinite(courseId),
  });
  const filesQuery = useCourseFiles(token, courseId, {
    enabled: Number.isFinite(courseId),
  });
  const colorsQuery = useUserColors(token);
  const localCourseColors = useCourseColorsPreference();

  const orderedFiles = useMemo(
    () => getOrderedCourseFiles(courseId, modulesQuery.data ?? [], filesQuery.data?.files ?? []),
    [courseId, modulesQuery.data, filesQuery.data?.files],
  );
  const currentFileIndex = orderedFiles.findIndex((entry) => entry.id === fileId);
  const prevFile = currentFileIndex > 0 ? (orderedFiles[currentFileIndex - 1] ?? null) : null;
  const nextFile =
    currentFileIndex >= 0 && currentFileIndex < orderedFiles.length - 1
      ? (orderedFiles[currentFileIndex + 1] ?? null)
      : null;

  const resource = fileQuery.data;
  const objectUrl = resource?.objectUrl ?? null;

  useEffect(() => {
    if (!resource?.blob || !Number.isFinite(fileId)) {
      return;
    }
    setActiveDocument({
      fileId,
      displayName: resource.displayName,
      blob: resource.blob,
    });
    return () => {
      clearActiveDocument(fileId);
    };
  }, [resource?.blob, resource?.displayName, fileId]);

  useEffect(() => {
    return () => {
      if (objectUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [objectUrl]);

  const fileKind = resource ? classifyFileKind(resource.mimeType, resource.displayName) : null;
  const courseName = courseQuery.data?.name?.trim();
  const currentCourseColor = Number.isFinite(courseId)
    ? resolveCourseColor(courseId, colorsQuery.data?.custom_colors, localCourseColors)
    : null;

  const canDownloadFile = Boolean(
    resource?.blob || (resource?.fileMeta && token && !isManualDownloading),
  );

  const headerActions = useMemo<readonly HeaderMenuAction[]>(() => {
    if (!resource) {
      return [];
    }
    return [
      {
        id: "download-file",
        label: "Descargar",
        icon: <DownloadSimple size={18} weight="bold" />,
        disabled: !canDownloadFile,
        onSelect: () => {
          if (resource.blob) {
            try {
              downloadBlob(resource.blob, resource.displayName);
            } catch {
              toast.error("No se pudo descargar el archivo.");
            }
            return;
          }
          void handleManualDownload();
        },
      },
    ];
    // handleManualDownload reads current component state/query on invocation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canDownloadFile, resource]);

  useEffect(() => {
    if (!resource?.displayName || !Number.isFinite(courseId) || !Number.isFinite(fileId)) {
      return;
    }
    void recordRecentFilePreference(
      {
        fileId,
        courseId,
        displayName: resource.displayName,
        courseName: courseName || undefined,
      },
      token,
    );
  }, [courseId, courseName, fileId, resource?.displayName, token]);

  async function handleManualDownload() {
    if (!resource?.fileMeta || !token || isManualDownloading) {
      return;
    }
    setIsManualDownloading(true);
    setManualDownloadResult(null);
    try {
      const result = await downloadAndCacheFile(token, courseId, resource.fileMeta);
      if (!result.ok) {
        setManualDownloadResult({
          resourceKey: currentResourceKey,
          quotaExceeded: result.error === "quota_exceeded",
          downloadFailed: result.error !== "quota_exceeded",
          errorDetail: result.message,
        });
        return;
      }
      await Promise.all([
        invalidateCourseCachedFileIds(courseId),
        invalidateStorageUsage(),
        fileQuery.refetch(),
      ]);
    } finally {
      setIsManualDownloading(false);
    }
  }

  async function handleShareOrOpen() {
    if (!resource?.blob) {
      return;
    }
    try {
      await shareOrDownloadBlob(resource.blob, resource.displayName, resource.mimeType);
    } catch {
      toast.error("No se pudo abrir ni compartir el archivo.");
    }
  }

  const effectiveQuotaExceeded = Boolean(
    resource?.quotaExceeded || activeManualDownloadResult?.quotaExceeded,
  );
  const effectiveDownloadFailed = Boolean(
    resource?.downloadFailed || activeManualDownloadResult?.downloadFailed,
  );
  const effectiveErrorDetail =
    resource?.downloadErrorDetail ?? activeManualDownloadResult?.errorDetail;

  return (
    <PageLayout
      title={resource?.displayName ?? "Archivo"}
      desktopPrefix={courseName || undefined}
      isSubmodule
      backTo={Number.isInteger(courseId) && courseId > 0 ? `/courses/${courseId}/modules` : "/"}
      accentColor={currentCourseColor}
      actions={headerActions}
      searchCourseId={Number.isInteger(courseId) && courseId > 0 ? courseId : null}
    >
      <section className="space-y-3 px-4 py-4 lg:px-10 lg:py-6 xl:px-12">
      {resource?.blob || prevFile || nextFile ? (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={!prevFile}
            aria-label="Archivo anterior"
            title={prevFile?.title ? `Anterior: ${prevFile.title}` : "No hay archivo anterior"}
            onClick={() => {
              if (prevFile) {
                void navigate(`/courses/${courseId}/files/${prevFile.id}`);
              }
            }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[var(--surface-border)]"
          >
            <CaretLeft size={16} weight="bold" aria-hidden="true" />
          </button>

          {resource?.blob ? (
            <button
              type="button"
              onClick={() => {
                void handleShareOrOpen();
              }}
              className="inline-flex shrink-0 items-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
            >
              Abrir / Compartir
            </button>
          ) : (
            <span aria-hidden="true" />
          )}

          <button
            type="button"
            disabled={!nextFile}
            aria-label="Siguiente archivo"
            title={nextFile?.title ? `Siguiente: ${nextFile.title}` : "No hay siguiente archivo"}
            onClick={() => {
              if (nextFile) {
                void navigate(`/courses/${courseId}/files/${nextFile.id}`);
              }
            }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[var(--surface-border)]"
          >
            <CaretRight size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {fileQuery.isPending ? (
        <LoadingState label="Cargando archivo..." />
      ) : !resource ? (
        <EmptyState title="No se encontró este archivo" />
      ) : effectiveQuotaExceeded ? (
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
      ) : !resource.blob && effectiveDownloadFailed ? (
        <Card className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {resource.displayName}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              No se pudo descargar el archivo desde Módulo 7.
              {effectiveErrorDetail ? ` (${effectiveErrorDetail})` : ""}
            </p>
          </div>
          <button
            type="button"
            disabled={isManualDownloading}
            onClick={() => {
              if (resource.requiresManualDownload) {
                void handleManualDownload();
              } else {
                void fileQuery.refetch();
              }
            }}
            className="w-full rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {isManualDownloading ? "Descargando..." : "Reintentar descarga"}
          </button>
        </Card>
      ) : !resource.blob && resource.requiresManualDownload ? (
        <Card className="space-y-3">
          <StorageFileRow
            as="div"
            name={resource.displayName}
            mimeType={resource.mimeType}
            sizeBytes={resource.sizeBytes}
            subtitle={`Supera el límite de sincronización automática (${autoDownloadLimitMb} MB)`}
            className="flex items-start gap-3"
            titleClassName="text-base font-semibold text-[var(--text-primary)]"
          />
          <button
            type="button"
            disabled={isManualDownloading}
            onClick={() => {
              void handleManualDownload();
            }}
            className="w-full rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {isManualDownloading ? "Descargando..." : "Descargar"}
          </button>
        </Card>
      ) : !resource.blob ? (
        <EmptyState
          title="Archivo no disponible sin conexión"
          description="Conéctate a internet para descargar este archivo y consultarlo offline."
        />
      ) : fileKind === "shareable" ? (
        <Card>
          <StorageFileRow
            as="div"
            name={resource.displayName}
            mimeType={resource.mimeType}
            sizeBytes={resource.sizeBytes}
            subtitle="Disponible sin conexión"
            className="flex items-start gap-3"
            titleClassName="text-base font-semibold text-[var(--text-primary)]"
          />
        </Card>
      ) : fileKind ? (
        <DocumentViewerErrorBoundary
          key={`${fileId}-${resource.updatedAt ?? ""}`}
          onShareOrOpen={() => {
            void handleShareOrOpen();
          }}
        >
          <Suspense fallback={<LoadingState label="Cargando visor..." />}>
            <LazyDocumentFileViewer
              uri={
                resource.objectUrl ??
                `offline://${fileId}/${encodeURIComponent(resource.displayName)}`
              }
              fileType={resource.fileType}
              fileData={resource.fileData}
              displayName={resource.displayName}
              fileKind={fileKind}
              pdfBlob={fileKind === "pdf" ? resource.blob : undefined}
              onPdfPageChange={(page, totalPages) => {
                setActiveDocumentPdfPage({ fileId, page, totalPages });
              }}
            />
          </Suspense>
        </DocumentViewerErrorBoundary>
      ) : null}
    </section>
    </PageLayout>
  );
}
