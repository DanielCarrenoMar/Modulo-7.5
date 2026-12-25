import { classifyModuleItem, type CanvasFile, type CanvasModuleItem } from "@modulo7/shared";
import { ArrowUpRight, Check } from "@phosphor-icons/react";
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Link } from "react-router";
import { EvaluationItemRow } from "../../../component/EvaluationItemRow.tsx";
import { FileItemRow } from "../../../component/FileItemRow.tsx";
import { ModuleItemIcon } from "../../../component/ModuleItemIcon.tsx";
import { formatFileTitleWithExtension } from "../../../lib/domain/fileHelpers.ts";
import {
  formatMegabytes,
  formatPageCount,
  isPdfFile,
} from "../moduleSelectionUtils.ts";

const LONG_PRESS_DURATION_MS = 450;
const LONG_PRESS_MOVE_THRESHOLD_PX = 10;

export interface SelectableModuleFileRowProps {
  fileId: number;
  title: string;
  href: string;
  file?: CanvasFile;
  showDownload?: boolean;
  isDownloading?: boolean;
  onDownload?: () => void;
  isSelectionMode?: boolean;
  isSelected?: boolean;
  pageCount?: number | null;
  onEnterSelectionMode?: (fileId: number) => void;
  onToggleFileSelection?: (fileId: number) => void;
}

export function SelectableModuleFileRow({
  fileId,
  title,
  href,
  file,
  showDownload = false,
  isDownloading = false,
  onDownload,
  isSelectionMode = false,
  isSelected = false,
  pageCount,
  onEnterSelectionMode,
  onToggleFileSelection,
}: SelectableModuleFileRowProps) {
  const pressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const didLongPressRef = useRef(false);
  const lastPointerTypeRef = useRef<string | null>(null);
  const canLongPress = !isSelectionMode && Boolean(onEnterSelectionMode);

  const clearLongPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (isSelectionMode || !onEnterSelectionMode || event.button > 0) {
      return;
    }
    lastPointerTypeRef.current = event.pointerType;
    didLongPressRef.current = false;
    pressOriginRef.current = { x: event.clientX, y: event.clientY };
    clearLongPress();
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = null;
      didLongPressRef.current = true;
      onEnterSelectionMode(fileId);
    }, LONG_PRESS_DURATION_MS);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const origin = pressOriginRef.current;
    if (!origin) {
      return;
    }
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_THRESHOLD_PX) {
      clearLongPress();
    }
  };

  const handlePointerEnd = () => {
    clearLongPress();
  };

  if (isSelectionMode) {
    const pagesLabel = isPdfFile(file) ? formatPageCount(pageCount) : "—";
    const sizeLabel = formatMegabytes(file?.size);

    return (
      <li>
        <label
          className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm transition ${
            isSelected
              ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]/30 text-[var(--text-primary)]"
              : "border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--brand-primary)]/50"
          }`}
        >
          <input
            type="checkbox"
            checked={isSelected}
            aria-label={title}
            onChange={() => {
              onToggleFileSelection?.(fileId);
            }}
            className="sr-only"
          />
          <span
            aria-hidden="true"
            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
              isSelected
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                : "border-[var(--surface-border)] bg-[var(--surface-bg)]"
            }`}
          >
            {isSelected ? <Check weight="bold" className="h-3 w-3" /> : null}
          </span>
          <ModuleItemIcon
            type="File"
            title={title}
            className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
          />
          <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <span className="min-w-0 max-w-full truncate font-medium">{title}</span>
            <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-normal text-[var(--text-secondary)]">
              <span>{pagesLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{sizeLabel}</span>
            </span>
          </span>
        </label>
      </li>
    );
  }

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <li
      style={canLongPress ? { WebkitTouchCallout: "none" } : undefined}
      className={canLongPress ? "select-none" : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerLeave={handlePointerEnd}
      onClickCapture={(event) => {
        if (didLongPressRef.current) {
          didLongPressRef.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onContextMenu={(event) => {
        if (
          didLongPressRef.current ||
          (canLongPress && lastPointerTypeRef.current !== "mouse")
        ) {
          event.preventDefault();
        }
      }}
    >
      <FileItemRow
        as="div"
        title={title}
        href={href}
        showDownload={showDownload}
        isDownloading={isDownloading}
        onDownload={onDownload}
      />
    </li>
  );
}

interface ModuleItemRowProps {
  courseId: number;
  item: CanvasModuleItem;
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

export function ModuleItemRow({
  courseId,
  item,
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
}: ModuleItemRowProps) {
  const action = classifyModuleItem(item, courseId);

  if (action.kind === "subheader" || item.type === "SubHeader") {
    return (
      <li className="pt-2 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
        {item.title}
      </li>
    );
  }

  if (isSelectionMode && action.kind !== "in_app_file") {
    const typeLabel =
      action.kind === "in_app_page"
        ? "Página"
        : action.kind === "in_app_assignment"
          ? "Tarea"
          : action.kind === "external_quiz"
            ? "Evaluación"
            : null;
    const isExternal =
      action.kind === "external_quiz" ||
      action.kind === "external_discussion" ||
      action.kind === "external_link";

    return (
      <li
        data-disabled="true"
        className={`flex select-none items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] opacity-50 ${
          isExternal
            ? "border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)]"
            : "border-[var(--surface-border)]"
        }`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          <ModuleItemIcon type={item.type} title={item.title} />
          <span className="truncate">{item.title}</span>
        </span>
        {typeLabel ? (
          <span className="shrink-0 text-xs font-medium text-[var(--brand-secondary)]">
            {typeLabel}
          </span>
        ) : (
          <ArrowUpRight
            weight="bold"
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-[var(--brand-secondary)]"
          />
        )}
      </li>
    );
  }

  switch (action.kind) {
    case "in_app_page":
      return (
        <li>
          <Link
            to={`/courses/${courseId}/pages/${encodeURIComponent(action.pageUrl)}`}
            state={{ backTo: `/courses/${courseId}/modules` }}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <ModuleItemIcon type={item.type} />
              <span>{item.title}</span>
            </span>
            <span className="shrink-0 text-xs font-medium text-[var(--brand-secondary)]">
              Página
            </span>
          </Link>
        </li>
      );

    case "in_app_assignment":
      return (
        <li>
          <Link
            to={`/courses/${courseId}/assignments/${action.assignmentId}`}
            state={{ backTo: `/courses/${courseId}/modules` }}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <ModuleItemIcon type={item.type} />
              <span>{item.title}</span>
            </span>
            <span className="shrink-0 text-xs font-medium text-[var(--brand-secondary)]">
              Tarea
            </span>
          </Link>
        </li>
      );

    case "in_app_file": {
      const file = filesById[action.fileId];
      const displayTitle = formatFileTitleWithExtension(item.title, file);
      const isCached = Boolean(cachedFileIds[action.fileId]);
      const needsManualDownload = Boolean(file && !isCached && file.size > autoDownloadLimitBytes);
      const isDownloading = downloadingFileId === action.fileId;

      return (
        <SelectableModuleFileRow
          fileId={action.fileId}
          title={displayTitle}
          href={`/courses/${courseId}/files/${action.fileId}`}
          file={file}
          showDownload={Boolean(needsManualDownload && file)}
          isDownloading={isDownloading}
          onDownload={
            file
              ? () => {
                  onDownloadFile(file);
                }
              : undefined
          }
          isSelectionMode={isSelectionMode}
          isSelected={Boolean(selectedFileIds?.[action.fileId])}
          pageCount={filePageCounts?.[action.fileId]}
          onEnterSelectionMode={onEnterSelectionMode}
          onToggleFileSelection={onToggleFileSelection}
        />
      );
    }

    case "external_quiz":
      return (
        <EvaluationItemRow
          title={item.title}
          externalUrl={action.url}
          externalLabel={action.label}
        />
      );

    case "external_discussion":
    case "external_link":
      return (
        <li>
          <a
            href={action.url}
            target="_blank"
            rel="noopener noreferrer"
            title={action.label}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            <span className="flex min-w-0 flex-1 items-center gap-2.5">
              <ModuleItemIcon type={item.type} title={item.title} />
              <span>{item.title}</span>
            </span>
            <ArrowUpRight
              weight="bold"
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-[var(--brand-secondary)]"
            />
          </a>
        </li>
      );
  }
}
