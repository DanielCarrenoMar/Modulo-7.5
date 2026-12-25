import {
  formatBase20,
  toBase20,
  type AssignmentFieldDiff,
  type CanvasAssignment,
} from "@modulo7/shared";
import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { useParams } from "react-router";
import { createCanvasRepository } from "../../lib/canvas/canvasRepository.ts";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { getErrorMessage, toast } from "../../lib/ui/toast/toastStore.ts";
import {
  invalidateCourseAssignments,
  revalidateCourseAssignment,
  useAssignmentDiffs,
  useCourseAssignments,
} from "./coursesService.ts";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { Button } from "../../component/Button.tsx";
import { Card } from "../../component/Card.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import { StorageFileRow } from "../../component/StorageFileRow.tsx";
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

function getSubmissionAttemptsLabel(assignment: CanvasAssignment): string {
  const submission = assignment.submission;
  const attemptsUsed =
    typeof submission?.attempt === "number" && submission.attempt >= 0
      ? submission.attempt
      : submission && (submission.submitted_at || submission.workflow_state !== "unsubmitted")
        ? 1
        : 0;
  const allowedAttempts = assignment.allowed_attempts;
  if (typeof allowedAttempts === "number" && allowedAttempts > 0) {
    return `Intentos: ${attemptsUsed} de ${allowedAttempts}`;
  }
  return `Intentos: ${attemptsUsed} (ilimitados)`;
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
  const fileInputId = useId();

  const [queue, setQueue] = useState<QueuedUploadItem[]>([]);
  const [rejectedMessages, setRejectedMessages] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dragCounterRef = useRef(0);

  const assignmentsQuery = useCourseAssignments(token, courseId);
  const diffsQuery = useAssignmentDiffs(courseId, assignmentId, {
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

  // oxlint-disable-next-line react/preserve-manual-memoization
  const enqueueFiles = useCallback(
    (incomingFiles: File[]) => {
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
    },
    // oxlint-disable-next-line react/preserve-manual-memoization
    [assignment],
  );

  const [prevCanOnlineUpload, setPrevCanOnlineUpload] = useState(canOnlineUpload);
  if (prevCanOnlineUpload !== canOnlineUpload) {
    setPrevCanOnlineUpload(canOnlineUpload);
    if (!canOnlineUpload) {
      setIsDragging(false);
    }
  }

  useEffect(() => {
    if (!canOnlineUpload) {
      dragCounterRef.current = 0;
      return;
    }

    function hasDraggedFiles(event: globalThis.DragEvent): boolean {
      const types = event.dataTransfer?.types;
      return Boolean(types && Array.from(types).includes("Files"));
    }

    function handleWindowDragEnter(event: globalThis.DragEvent) {
      if (!hasDraggedFiles(event)) {
        return;
      }
      event.preventDefault();
      dragCounterRef.current += 1;
      setIsDragging(true);
    }

    function handleWindowDragOver(event: globalThis.DragEvent) {
      if (!hasDraggedFiles(event)) {
        return;
      }
      event.preventDefault();
    }

    function handleWindowDragLeave(event: globalThis.DragEvent) {
      if (!hasDraggedFiles(event)) {
        return;
      }
      event.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setIsDragging(false);
      }
    }

    function handleWindowDrop(event: globalThis.DragEvent) {
      if (!hasDraggedFiles(event)) {
        return;
      }
      event.preventDefault();
      dragCounterRef.current = 0;
      setIsDragging(false);
      if (isSubmitting) {
        return;
      }
      const dropped = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
      enqueueFiles(dropped);
    }

    window.addEventListener("dragenter", handleWindowDragEnter);
    window.addEventListener("dragover", handleWindowDragOver);
    window.addEventListener("dragleave", handleWindowDragLeave);
    window.addEventListener("drop", handleWindowDrop);

    return () => {
      window.removeEventListener("dragenter", handleWindowDragEnter);
      window.removeEventListener("dragover", handleWindowDragOver);
      window.removeEventListener("dragleave", handleWindowDragLeave);
      window.removeEventListener("drop", handleWindowDrop);
    };
  }, [canOnlineUpload, enqueueFiles, isSubmitting]);

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
    event.currentTarget.value = "";
    enqueueFiles(selected);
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

    const client = createCanvasRepository(token);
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
      await invalidateCourseAssignments(token, courseId);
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
    await revalidateCourseAssignment(token, courseId, assignmentId);
  }, [assignmentId, courseId, token]);

  return (
    <PageLayout
      title="Tarea"
      isSubmodule
      backTo={Number.isInteger(courseId) && courseId > 0 ? `/courses/${courseId}` : "/"}
      contentWidth="medium"
      searchCourseId={Number.isInteger(courseId) && courseId > 0 ? courseId : null}
    >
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

            {assignment.submission &&
            (assignment.submission.submitted_at ||
              assignment.submission.workflow_state !== "unsubmitted" ||
              (assignment.submission.attachments?.length ?? 0) > 0) ? (
              <Card className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Última entrega
                  </h3>
                  {assignment.submission.late ? (
                    <span className="text-xs font-medium text-amber-600">Entrega tardía</span>
                  ) : null}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Fecha de entrega:{" "}
                  {assignment.submission.submitted_at
                    ? (
                        Reflect.construct(Date, [assignment.submission.submitted_at]) as Date
                      ).toLocaleString("es-VE")
                    : "Sin fecha registrada"}
                </p>
                {assignment.submission.attachments &&
                assignment.submission.attachments.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      Archivos asociados:
                    </p>
                    <ul className="space-y-1.5">
                      {assignment.submission.attachments.map((file) => (
                        <StorageFileRow
                          key={file.id}
                          name={file.display_name || file.filename}
                          mimeType={file["content-type"]}
                          sizeBytes={typeof file.size === "number" ? file.size : null}
                          href={file.url}
                          className="flex items-center justify-between gap-3 rounded-md border border-[var(--surface-border)] px-3 py-2 text-xs"
                          titleClassName={
                            file.url
                              ? "block truncate font-medium text-[var(--brand-secondary)] underline"
                              : "block truncate font-medium text-[var(--text-primary)]"
                          }
                        />
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">Sin archivos adjuntos.</p>
                )}
              </Card>
            ) : null}

            {canOnlineUpload ? (
              <Card className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Entrega de archivos
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {getSubmissionAttemptsLabel(assignment)}
                  </p>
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
                  className={`rounded-lg border-2 border-dashed p-4 text-center transition-colors ${
                    isDragging
                      ? "border-[var(--brand-primary)] bg-[var(--surface-elevated)]"
                      : "border-[var(--surface-border)]"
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
                      <StorageFileRow
                        key={item.id}
                        name={item.file.name}
                        mimeType={item.file.type}
                        sizeBytes={item.file.size}
                        subtitle={`${formatUploadStatus(item.status)}${item.errorMessage ? ` (${item.errorMessage})` : ""}`}
                        className="flex items-center justify-between gap-3 rounded-md border border-[var(--border-subtle)] px-3 py-2 text-xs"
                        titleClassName="truncate font-medium text-[var(--text-primary)]"
                        trailing={
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleRemoveQueuedFile(item.id)}
                            className="rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            Quitar
                          </button>
                        }
                      />
                    ))}
                  </ul>
                ) : null}

                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    disabled={queue.length === 0 || isSubmitting}
                    onClick={() => {
                      void handleSubmitFiles();
                    }}
                  >
                    {isSubmitting ? "Enviando entrega..." : "Entregar"}
                  </Button>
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
      {isDragging && canOnlineUpload ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border-2 border-dashed border-[var(--brand-primary)] bg-[var(--surface-card)] p-8 text-center shadow-xl">
            <p className="text-base font-semibold text-[var(--text-primary)]">
              Suelta los archivos aquí
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Se agregarán a la cola de entrega
            </p>
          </div>
        </div>
      ) : null}
    </PullToRefresh>
    </PageLayout>
  );
}
