import type { CanvasFile, CanvasModule } from "@modulo7/shared";
import { Card } from "../../../component/Card.tsx";
import { ChevronDownIcon } from "../../../component/ModuleItemIcon.tsx";
import { ModuleItemRow } from "./ModuleItemRow.tsx";

interface ModuleGroupCardProps {
  courseId: number;
  courseModule: CanvasModule;
  isExpanded: boolean;
  onToggle: (moduleId: number) => void;
  filesById: Readonly<Record<number, CanvasFile>>;
  cachedFileIds: Readonly<Record<number, true>>;
  autoDownloadLimitBytes: number;
  downloadingFileId: number | null;
  onDownloadFile: (file: CanvasFile) => void;
  isSelectionMode?: boolean;
  selectedFileIds?: Readonly<Record<number, true>>;
  filePageCounts?: Readonly<Record<number, number | null | undefined>>;
  onEnterSelectionMode?: (fileId: number) => void;
  onToggleFileSelection?: (fileId: number) => void;
}

export function ModuleGroupCard({
  courseId,
  courseModule,
  isExpanded,
  onToggle,
  filesById,
  cachedFileIds,
  autoDownloadLimitBytes,
  downloadingFileId,
  onDownloadFile,
  isSelectionMode = false,
  selectedFileIds,
  filePageCounts,
  onEnterSelectionMode,
  onToggleFileSelection,
}: ModuleGroupCardProps) {
  const sortedItems = [...(courseModule.items ?? [])].sort((a, b) => a.position - b.position);
  const panelId = `course-module-panel-${courseModule.id}`;
  const itemsLabel = sortedItems.length === 1 ? "1 elemento" : `${sortedItems.length} elementos`;

  return (
    <Card className="overflow-hidden !p-0">
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls={panelId}
        onClick={() => {
          onToggle(courseModule.id);
        }}
        className="flex w-full cursor-pointer items-center justify-between gap-3 p-3 text-left transition-colors hover:bg-[var(--surface-elevated)]"
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDownIcon
            className={`h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-200 ${
              isExpanded ? "rotate-0" : "-rotate-90"
            }`}
          />
          <span className="text-sm font-semibold text-[var(--text-primary)]">
            {courseModule.name}
          </span>
        </span>
        <span className="shrink-0 text-xs text-[var(--text-secondary)]">{itemsLabel}</span>
      </button>

      {isExpanded ? (
        <div id={panelId} className="px-3 pb-3">
          {sortedItems.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">Sin contenidos.</p>
          ) : (
            <ul className="space-y-2">
              {sortedItems.map((item) => (
                <ModuleItemRow
                  key={item.id}
                  courseId={courseId}
                  item={item}
                  filesById={filesById}
                  cachedFileIds={cachedFileIds}
                  autoDownloadLimitBytes={autoDownloadLimitBytes}
                  downloadingFileId={downloadingFileId}
                  onDownloadFile={onDownloadFile}
                  isSelectionMode={isSelectionMode}
                  selectedFileIds={selectedFileIds}
                  filePageCounts={filePageCounts}
                  onEnterSelectionMode={onEnterSelectionMode}
                  onToggleFileSelection={onToggleFileSelection}
                />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </Card>
  );
}
