import type { CanvasFile } from "@modulo7/shared";
import { MagnifyingGlass, Notebook, X } from "@phosphor-icons/react";
import { useState } from "react";
import { notebookRepository } from "../../../lib/courses/repository/notebookRepository.ts";
import { Button } from "../../../component/Button.tsx";
import { Card } from "../../../component/Card.tsx";
import { FileItemRow } from "../../../component/FileItemRow.tsx";
import { ChevronDownIcon } from "../../../component/ModuleItemIcon.tsx";

export interface NotebookModalFileItem {
  file: CanvasFile;
  isCached: boolean;
}

export interface NotebookModalModuleGroup {
  id: string;
  moduleId?: number;
  title: string;
  files: readonly NotebookModalFileItem[];
}

interface NotebookExportModalProps {
  courseId: number;
  courseName: string;
  groups: readonly NotebookModalModuleGroup[];
  expandedModuleIds: Readonly<Record<number, true>>;
  onToggleModule: (moduleId: number) => void;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (selectedFiles: CanvasFile[], notebookName: string) => void;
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

interface SelectableFileRowProps {
  item: NotebookModalFileItem;
  isSelected: boolean;
  isDisabled: boolean;
  onToggle: (fileId: number) => void;
}

/**
 * Envuelve FileItemRow para hacerlo seleccionable mediante checkbox,
 * reutilizando los mismos íconos de tipo de archivo de la sección Módulos.
 */
function SelectableFileRow({ item, isSelected, isDisabled, onToggle }: SelectableFileRowProps) {
  const { file, isCached } = item;
  const checkboxId = `notebook-file-${file.id}`;
  const displayName = file.display_name || file.filename || `Archivo ${file.id}`;
  const sizeLabel = formatFileSize(file.size);
  const subtitle = `${isCached ? "Descargado" : "Sin descargar"}${sizeLabel ? ` · ${sizeLabel}` : ""}`;

  return (
    <label
      htmlFor={checkboxId}
      aria-label={displayName}
      className={`block rounded-xl transition ${isDisabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      <FileItemRow
        as="div"
        title={displayName}
        subtitle={subtitle}
        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm text-[var(--text-primary)] transition ${
          isSelected
            ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]/30"
            : "border-[var(--surface-border)] bg-[var(--surface-elevated)] hover:border-[var(--brand-primary)]/50"
        }`}
        trailing={
          <input
            id={checkboxId}
            type="checkbox"
            aria-label={displayName}
            checked={isSelected}
            disabled={isDisabled}
            onChange={() => {
              onToggle(file.id);
            }}
            className="h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
          />
        }
      />
    </label>
  );
}

/**
 * Modal para seleccionar hasta 20 archivos de un curso (agrupados por módulo,
 * descargados o no) antes de crear un cuaderno en Gemini Notebook.
 */
export function NotebookExportModal({
  courseId,
  courseName,
  groups,
  expandedModuleIds,
  onToggleModule,
  isSubmitting,
  onClose,
  onConfirm,
}: NotebookExportModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [notebookSuffix, setNotebookSuffix] = useState(courseName);
  const [searchQuery, setSearchQuery] = useState("");
  const [isUnlinkedExpanded, setIsUnlinkedExpanded] = useState(true);
  const notebookPrefix = `M75-${courseId}-`;

  const allFilesMap = new Map<number, NotebookModalFileItem>();
  for (const group of groups) {
    for (const item of group.files) {
      if (!allFilesMap.has(item.file.id)) {
        allFilesMap.set(item.file.id, item);
      }
    }
  }
  const allFiles = Array.from(allFilesMap.values());

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredGroups = groups
    .map((group) => {
      const files = normalizedQuery
        ? group.files.filter(({ file }) => {
            const name = (file.display_name || file.filename || "").toLowerCase();
            return name.includes(normalizedQuery);
          })
        : group.files;
      return { ...group, files };
    })
    .filter((group) => group.files.length > 0);

  const visibleFilesMap = new Map<number, NotebookModalFileItem>();
  for (const group of filteredGroups) {
    for (const item of group.files) {
      if (!visibleFilesMap.has(item.file.id)) {
        visibleFilesMap.set(item.file.id, item);
      }
    }
  }
  const visibleFiles = Array.from(visibleFilesMap.values());

  const targetList = normalizedQuery ? visibleFiles : allFiles;
  const selectableLimit = Math.min(targetList.length, notebookRepository.maxExportFiles);
  const firstSelectableIds = targetList
    .slice(0, notebookRepository.maxExportFiles)
    .map((item) => item.file.id);
  const allSelectableChosen =
    selectableLimit > 0 && firstSelectableIds.every((id) => selectedIds.has(id));
  const limitReached = selectedIds.size >= notebookRepository.maxExportFiles;

  function toggleFile(fileId: number): void {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) {
        next.delete(fileId);
      } else if (next.size < notebookRepository.maxExportFiles) {
        next.add(fileId);
      }
      return next;
    });
  }

  function toggleGroup(group: NotebookModalModuleGroup): void {
    if (group.moduleId !== undefined) {
      onToggleModule(group.moduleId);
      return;
    }
    setIsUnlinkedExpanded((prev) => !prev);
  }

  function handleSelectAll(): void {
    if (allSelectableChosen) {
      if (!normalizedQuery) {
        setSelectedIds(new Set());
      } else {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of firstSelectableIds) {
            next.delete(id);
          }
          return next;
        });
      }
      return;
    }

    setSelectedIds((prev) => {
      const next = new Set(normalizedQuery ? prev : []);
      for (const { file } of targetList) {
        if (next.size >= notebookRepository.maxExportFiles) {
          break;
        }
        next.add(file.id);
      }
      return next;
    });
  }

  function handleConfirm(): void {
    const selectedFiles = allFiles
      .filter((item) => selectedIds.has(item.file.id))
      .map((item) => item.file);
    const suffix = notebookSuffix.trim() || courseName;
    onConfirm(selectedFiles, `${notebookPrefix}${suffix}`);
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
          <h2
            id="notebook-export-modal-title"
            className="flex items-center gap-2 text-base font-bold text-[var(--text-primary)]"
          >
            <Notebook className="h-5 w-5 text-[var(--brand-primary)]" />
            Crear cuaderno en Notebook
          </h2>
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

        <label className="block space-y-1">
          <span className="block text-xs font-medium text-[var(--text-secondary)]">
            Nombre del cuaderno
          </span>
          <div className="flex items-center overflow-hidden rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] focus-within:border-[var(--brand-primary)]">
            <span className="shrink-0 border-r border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs font-bold text-[var(--brand-primary)] select-none">
              {notebookPrefix}
            </span>
            <input
              type="text"
              aria-label="Nombre del cuaderno"
              value={notebookSuffix}
              disabled={isSubmitting}
              placeholder={courseName}
              onChange={(event) => {
                setNotebookSuffix(event.target.value);
              }}
              className="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none disabled:opacity-50"
            />
          </div>
        </label>

        {allFiles.length > 0 ? (
          <div className="relative">
            <MagnifyingGlass className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              type="search"
              aria-label="Buscar archivos"
              placeholder="Buscar archivos..."
              value={searchQuery}
              disabled={isSubmitting}
              onChange={(event) => {
                setSearchQuery(event.target.value);
              }}
              className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] py-2 pr-8 pl-9 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--brand-primary)] focus:outline-none disabled:opacity-50"
            />
            {searchQuery.length > 0 ? (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                disabled={isSubmitting}
                onClick={() => {
                  setSearchQuery("");
                }}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-[var(--text-secondary)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-2 border-y border-[var(--surface-border)] py-2.5">
          <span
            aria-live="polite"
            className="rounded-full bg-[var(--brand-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--brand-primary)]"
          >
            {selectedIds.size}/{notebookRepository.maxExportFiles}
          </span>
          {allFiles.length > 0 ? (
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

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {allFiles.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
              Este curso no tiene archivos registrados. Se creará el cuaderno con un resumen del
              curso.
            </p>
          ) : filteredGroups.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
              No se encontraron archivos que coincidan con &ldquo;{searchQuery.trim()}&rdquo;.
            </p>
          ) : (
            filteredGroups.map((group) => {
              const isGroupOpen =
                group.moduleId !== undefined
                  ? Boolean(expandedModuleIds[group.moduleId])
                  : isUnlinkedExpanded;
              const isExpanded = normalizedQuery.length > 0 || isGroupOpen;
              const panelId = `notebook-module-panel-${group.id}`;
              const countLabel =
                group.files.length === 1 ? "1 archivo" : `${group.files.length} archivos`;

              return (
                <Card key={group.id} className="overflow-hidden !p-0">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                    onClick={() => {
                      toggleGroup(group);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 p-3 text-left transition-colors hover:bg-[var(--surface-elevated)]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <ChevronDownIcon
                        className={`h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-200 ${
                          isExpanded ? "rotate-0" : "-rotate-90"
                        }`}
                      />
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {group.title}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-[var(--text-secondary)]">
                      {countLabel}
                    </span>
                  </button>

                  {isExpanded ? (
                    <div id={panelId} className="space-y-2 px-3 pb-3">
                      {group.files.map((item) => {
                        const isSelected = selectedIds.has(item.file.id);
                        const isDisabled = isSubmitting || (!isSelected && limitReached);
                        return (
                          <SelectableFileRow
                            key={item.file.id}
                            item={item}
                            isSelected={isSelected}
                            isDisabled={isDisabled}
                            onToggle={toggleFile}
                          />
                        );
                      })}
                    </div>
                  ) : null}
                </Card>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="secondary" disabled={isSubmitting} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={isSubmitting || (allFiles.length > 0 && selectedIds.size === 0)}
            onClick={handleConfirm}
          >
            {isSubmitting ? "Creando cuaderno..." : "Crear cuaderno"}
          </Button>
        </div>
      </Card>
    </dialog>
  );
}
