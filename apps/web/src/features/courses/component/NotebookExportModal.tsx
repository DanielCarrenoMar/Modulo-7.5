import type { CanvasFile } from "@modulo7/shared";
import { Notebook, X } from "@phosphor-icons/react";
import { useState } from "react";
import { MAX_NOTEBOOK_EXPORT_FILES } from "../../../lib/notebook/notebookClient.ts";
import { Button } from "../../../ui/Button.tsx";
import { Card } from "../../../ui/Card.tsx";

export interface NotebookModalFileItem {
  file: CanvasFile;
  isCached: boolean;
}

interface NotebookExportModalProps {
  courseName: string;
  files: readonly NotebookModalFileItem[];
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (selectedFiles: CanvasFile[]) => void;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Modal para seleccionar hasta 20 archivos de un curso (descargados o no)
 * antes de crear un cuaderno en Gemini Notebook.
 */
export function NotebookExportModal({
  courseName,
  files,
  isSubmitting,
  onClose,
  onConfirm,
}: NotebookExportModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());

  const selectableLimit = Math.min(files.length, MAX_NOTEBOOK_EXPORT_FILES);
  const firstTwentyIds = files.slice(0, MAX_NOTEBOOK_EXPORT_FILES).map((item) => item.file.id);
  const allSelectableChosen =
    selectableLimit > 0 && firstTwentyIds.every((id) => selectedIds.has(id));
  const limitReached = selectedIds.size >= MAX_NOTEBOOK_EXPORT_FILES;

  function toggleFile(fileId: number): void {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) {
        next.delete(fileId);
      } else if (next.size < MAX_NOTEBOOK_EXPORT_FILES) {
        next.add(fileId);
      }
      return next;
    });
  }

  function handleSelectAll(): void {
    if (allSelectableChosen) {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(new Set(firstTwentyIds));
  }

  function handleConfirm(): void {
    const selectedFiles = files
      .filter((item) => selectedIds.has(item.file.id))
      .map((item) => item.file);
    onConfirm(selectedFiles);
  }

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="notebook-export-modal-title"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none max-h-none items-end justify-center border-0 bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:px-4 sm:py-6"
    >
      <Card className="flex max-h-[90dvh] w-full max-w-lg flex-col gap-4 rounded-b-none sm:rounded-b-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2
              id="notebook-export-modal-title"
              className="flex items-center gap-2 text-base font-bold text-[var(--text-primary)]"
            >
              <Notebook className="h-5 w-5 text-[var(--brand-primary)]" />
              Crear cuaderno en Notebook
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Selecciona hasta {MAX_NOTEBOOK_EXPORT_FILES} archivos de {courseName} (descargados o
              en línea).
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            disabled={isSubmitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-y border-[var(--surface-border)] py-2.5">
          <span
            aria-live="polite"
            className="rounded-full bg-[var(--brand-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--brand-primary)]"
          >
            {selectedIds.size}/{MAX_NOTEBOOK_EXPORT_FILES}
          </span>
          {files.length > 0 ? (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleSelectAll}
              className="text-xs font-semibold text-[var(--brand-primary)] transition hover:underline disabled:opacity-50"
            >
              {allSelectableChosen ? "Deseleccionar todos" : "Seleccionar todos"}
            </button>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {files.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
              Este curso no tiene archivos registrados. Se creará el cuaderno con un resumen del
              curso.
            </p>
          ) : (
            files.map(({ file, isCached }) => {
              const isSelected = selectedIds.has(file.id);
              const isDisabled = isSubmitting || (!isSelected && limitReached);
              const displayName = file.display_name || file.filename || `Archivo ${file.id}`;
              const sizeLabel = formatFileSize(file.size);

              return (
                <label
                  key={file.id}
                  aria-label={displayName}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition ${
                    isSelected
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]/30"
                      : "border-[var(--surface-border)] bg-[var(--surface-elevated)]"
                  } ${isDisabled ? "cursor-not-allowed opacity-60" : "hover:border-[var(--brand-primary)]/50"}`}
                >
                  <input
                    type="checkbox"
                    aria-label={displayName}
                    checked={isSelected}
                    disabled={isDisabled}
                    onChange={() => {
                      toggleFile(file.id);
                    }}
                    className="h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                      {displayName}
                    </span>
                    <span className="block text-[11px] text-[var(--text-secondary)]">
                      {isCached ? "Descargado" : "Sin descargar"}
                      {sizeLabel ? ` · ${sizeLabel}` : ""}
                    </span>
                  </span>
                </label>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="secondary" disabled={isSubmitting} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={isSubmitting || (files.length > 0 && selectedIds.size === 0)}
            onClick={handleConfirm}
          >
            {isSubmitting ? "Creando cuaderno..." : "Crear cuaderno"}
          </Button>
        </div>
      </Card>
    </dialog>
  );
}
