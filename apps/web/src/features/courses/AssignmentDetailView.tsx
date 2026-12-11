import { formatBase20, toBase20, type AssignmentFieldDiff } from "@modulo7/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useId, useState, type ChangeEvent, type DragEvent } from "react";
import { useParams } from "react-router";
import { createCanvasClient } from "../../lib/canvas/client.ts";
import {
  assignmentDiffsByAssignmentQueryOptions,
  canvasQueryKeys,
  courseAssignmentsQueryOptions,
  revalidateQueriesAndWait,
} from "../../lib/canvas/queries.ts";
import { getNavigatorOnline } from "../../lib/pwa/connectivity.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { getErrorMessage, toast } from "../../lib/toast/toastStore.ts";
import { Card } from "../../component/Card.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { validateAssignmentUploadFiles } from "./assignmentUploadValidation.ts";
import { ExternalRedirectCard } from "./component/ExternalRedirectCard.tsx";
import { SanitizedHtml } from "./component/SanitizedHtml.tsx";

type UploadItemStatus = "queued" | "pre-registering" | "uploading" | "uploaded" | "error";

interface QueuedUploadItem {
  id: string;
  file: File;
  status: UploadItemStatus;
  errorMessage?: string;
}

function isAssignmentLocked(lockAt?: string | null): boolean {
  if (!lockAt) {
    return false;
  }
  const timestamp = Date.parse(lockAt);
  return Number.isFinite(timestamp) && timestamp <= Date.now();
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatUploadStatus(status: UploadItemStatus): string {
  switch (status) {
    case "queued":
      return "En cola";
    case "pre-registering":
      return "Preparando subida...";
    case "uploading":
      return "Subiendo...";
    case "uploaded":
      return "Subido";
    case "error":
      return "Error";
  }
}

function formatChangeText(change: AssignmentFieldDiff): string {
  if (change.field === "due_at") {
    const prev =
      typeof change.previousValue === "string"
        ? (Reflect.construct(Date, [change.previousValue]) as Date).toLocaleString("es-VE")
        : "Sin fecha";
    const curr =
      typeof change.currentValue === "string"
        ? (Reflect.construct(Date, [change.currentValue]) as Date).toLocaleString("es-VE")
        : "Sin fecha";
    return `Fecha límite: ${prev} → ${curr}`;
  }
  if (change.field === "points_possible") {
    return `Puntaje: ${change.previousValue ?? "Sin puntaje"} → ${change.currentValue ?? "Sin puntaje"}`;
  }
  return "Instrucciones actualizadas";
}

export function AssignmentDetailView() {
  const token = usePat() ?? "";
  const params = useParams();
  const courseId = Number(params.courseId);
  const assignmentId = Number(params.assignmentId);
  const queryClient = useQueryClient();
  const fileInputId = useId();

  const [queue, setQueue] = useState<QueuedUploadItem[]>([]);
  const [rejectedMessages, setRejectedMessages] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const assignmentsQuery = useQuery(courseAssignmentsQueryOptions(token, courseId));
  const diffsQuery = useQuery({
    ...assignmentDiffsByAssignmentQueryOptions(courseId, assignmentId),
    enabled:
      assignmentsQuery.isFetched && Number.isFinite(courseId) && Number.isFinite(assignmentId),
  });

  const assignment = assignmentsQuery.data?.find((item) => item.id === assignmentId);
  const diffs = diffsQuery.data ?? [];

  const base20Score = assignment
    ? toBase20(assignment.submission?.score, assignment.points_possible)
    : null;

  const canOnlineUpload =
    Boolean(assignment?.submission_types?.includes("online_upload")) &&
    !isAssignmentLocked(assignment?.lock_at);

  const acceptAttr =
    assignment?.allowed_extensions && assignment.allowed_extensions.length > 0
      ? assignment.allowed_extensions
          .map((ext) => {
            const clean = ext.trim().replace(/^\.+/, "");
            return clean ? `.${clean}` : "";
          })
          .filter(Boolean)
          .join(",")
      : undefined;

  function enqueueFiles(incomingFiles: File[]) {
    if (!assignment || incomingFiles.length === 0) {
      return;
    }

    const { validFiles, rejectedFiles } = validateAssignmentUploadFiles(
      incomingFiles,
      assignment.allowed_extensions,
    );

    if (rejectedFiles.length > 0) {
      setRejectedMessages(rejectedFiles.map((entry) => `${entry.file.name}: ${entry.reason}`));
    } else {
      setRejectedMessages([]);
    }

    if (validFiles.length > 0) {
      setQueue((prev) => [
        ...prev,
        ...validFiles.map((file) => ({
          id: `${file.name}-${file.size}-${crypto.randomUUID()}`,
          file,
          status: "queued" as const,
        })),
      ]);
    }
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
    event.currentTarget.value = "";
    enqueueFiles(selected);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!isDragging) {
      setIsDragging(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const dropped = Array.from(event.dataTransfer.files);
    enqueueFiles(dropped);
  }

  function handleRemoveQueuedFile(itemId: string) {
    setQueue((prev) => prev.filter((item) => item.id !== itemId));
  }

  function updateItemStatus(itemId: string, status: UploadItemStatus, errorMessage?: string) {
    setQueue((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, status, errorMessage } : item)),
    );
  }

  async function handleSubmitFiles() {
    if (queue.length === 0 || isSubmitting || !token) {
      return;
    }

    setIsSubmitting(true);

    const client = createCanvasClient(token);
    const confirmedFileIds: number[] = [];

    try {
      for (const item of queue) {
        updateItemStatus(item.id, "pre-registering");
        try {
          const preRegistered = await client.preRegisterAssignmentFileUpload(
            courseId,
            assignmentId,
            {
              name: item.file.name,
              size: item.file.size,
              contentType: item.file.type || "application/octet-stream",
            },
          );

          updateItemStatus(item.id, "uploading");
          const confirmed = await client.uploadFileToStorage(
            preRegistered.upload_url,
            preRegistered.upload_params,
            item.file,
            preRegistered.file_param,
          );

          confirmedFileIds.push(confirmed.id);
          updateItemStatus(item.id, "uploaded");
        } catch (error) {
          const message = error instanceof Error ? error.message : "No se pudo subir este archivo.";
          updateItemStatus(item.id, "error", message);
          throw error;
        }
      }

      await client.submitAssignmentFiles(courseId, assignmentId, confirmedFileIds);
      await queryClient.invalidateQueries({
        queryKey: courseAssignmentsQueryOptions(token, courseId).queryKey,
      });
      setQueue([]);
      toast.info("Entrega enviada correctamente.");
    } catch (error) {
      const message = getErrorMessage(error, "No se pudo completar la entrega de archivos.");
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  const handleRefresh = useCallback(async () => {
    if (!token || !Number.isFinite(courseId) || courseId <= 0) {
      return;
    }
    if (!getNavigatorOnline()) {
      toast.info("Sin conexión. Mostrando tarea guardada.");
      return;
    }
    await revalidateQueriesAndWait(queryClient, [
      canvasQueryKeys.courseAssignments(token, courseId),
    ]);
    await queryClient.invalidateQueries({
      queryKey: assignmentDiffsByAssignmentQueryOptions(courseId, assignmentId).queryKey,
    });
  }, [assignmentId, courseId, queryClient, token]);

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      <section className="space-y-4">
        {assignmentsQuery.isPending ? (
          <LoadingState label="Cargando detalle de la tarea..." />
        ) : !assignment ? (
          <EmptyState title="No se encontró esta tarea" />
        ) : (
          <div className="space-y-4">
            <Card className="space-y-3">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                {assignment.name}
              </h2>
              <div className="flex flex-wrap gap-3 text-xs text-[var(--text-secondary)]">
                <span>Calificación: {formatBase20(base20Score)}</span>
                {assignment.due_at ? (
                  <span>
                    Fecha límite:{" "}
                    {(Reflect.construct(Date, [assignment.due_at]) as Date).toLocaleString("es-VE")}
                  </span>
                ) : null}
              </div>
              {assignment.description ? <SanitizedHtml html={assignment.description} /> : null}
            </Card>

            {diffs.length > 0 ? (
              <Card className="space-y-2.5">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Historial de cambios
                </h3>
                <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
                  {diffs.map((diff) => (
                    <li key={diff.id} className="space-y-1">
                      {diff.changes.map((change) => (
                        <p key={change.field}>{formatChangeText(change)}</p>
                      ))}
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}

            {canOnlineUpload ? (
              <Card className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Entrega de archivos
                  </h3>
                  {assignment.allowed_extensions && assignment.allowed_extensions.length > 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Extensiones permitidas:{" "}
                      {assignment.allowed_extensions
                        .map((ext) => `.${ext.trim().replace(/^\.+/, "")}`)
                        .join(", ")}
                    </p>
                  ) : null}
                </div>

                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`rounded-lg border-2 border-dashed p-4 text-center transition-colors ${
                    isDragging
                      ? "border-[var(--accent-primary)] bg-[var(--surface-secondary)]"
                      : "border-[var(--border-subtle)]"
                  }`}
                >
                  <label
                    htmlFor={fileInputId}
                    className="block cursor-pointer space-y-1 text-sm text-[var(--text-secondary)]"
                  >
                    <span className="font-medium text-[var(--text-primary)]">
                      Selecciona uno o varios archivos
                    </span>
                    <span className="block text-xs">
                      o arrástralos y suéltalos aquí para agregarlos a la cola
                    </span>
                  </label>
                  <input
                    id={fileInputId}
                    type="file"
                    multiple
                    accept={acceptAttr}
                    disabled={isSubmitting}
                    onChange={handleFileInputChange}
                    className="sr-only"
                  />
                </div>

                {rejectedMessages.length > 0 ? (
                  <output className="block rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-700">
                    <p className="font-medium">Archivos rechazados:</p>
                    <ul className="mt-1 list-disc pl-4">
                      {rejectedMessages.map((msg) => (
                        <li key={msg}>{msg}</li>
                      ))}
                    </ul>
                  </output>
                ) : null}

                {queue.length > 0 ? (
                  <ul className="space-y-2">
                    {queue.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 rounded-md border border-[var(--border-subtle)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-[var(--text-primary)]">
                            {item.file.name}
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            {formatFileSize(item.file.size)} · {formatUploadStatus(item.status)}
                            {item.errorMessage ? ` (${item.errorMessage})` : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleRemoveQueuedFile(item.id)}
                          className="rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          Quitar
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="flex items-center justify-between gap-3">
                  {assignment.html_url ? (
                    <a
                      href={assignment.html_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium text-[var(--brand-secondary)] underline"
                    >
                      Ver en Módulo 7
                    </a>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    disabled={queue.length === 0 || isSubmitting}
                    onClick={() => {
                      void handleSubmitFiles();
                    }}
                    className="rounded-md bg-[var(--accent-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {isSubmitting ? "Enviando entrega..." : "Enviar entrega"}
                  </button>
                </div>
              </Card>
            ) : (
              <ExternalRedirectCard
                title="Entregar en Módulo 7"
                description="Las entregas de tareas y exámenes supervisados se realizan directamente en la plataforma oficial de la UCAB."
                url={assignment.html_url}
                actionLabel="Abrir entrega en Módulo 7"
              />
            )}
          </div>
        )}
      </section>
    </PullToRefresh>
  );
}
