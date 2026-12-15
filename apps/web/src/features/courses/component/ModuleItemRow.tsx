import { classifyModuleItem, type CanvasFile, type CanvasModuleItem } from "@modulo7/shared";
import { ArrowUpRight } from "@phosphor-icons/react";
import { Link } from "react-router";
import { EvaluationItemRow } from "../../../component/EvaluationItemRow.tsx";
import { FileItemRow } from "../../../component/FileItemRow.tsx";
import { ModuleItemIcon } from "../../../component/ModuleItemIcon.tsx";
import { formatFileTitleWithExtension } from "../../../lib/domain/fileHelpers.ts";

interface ModuleItemRowProps {
  courseId: number;
  item: CanvasModuleItem;
  filesById: Readonly<Record<number, CanvasFile>>;
  cachedFileIds: Readonly<Record<number, true>>;
  autoDownloadLimitBytes: number;
  downloadingFileId: number | null;
  onDownloadFile: (file: CanvasFile) => void;
}

export function ModuleItemRow({
  courseId,
  item,
  filesById,
  cachedFileIds,
  autoDownloadLimitBytes,
  downloadingFileId,
  onDownloadFile,
}: ModuleItemRowProps) {
  const action = classifyModuleItem(item, courseId);

  if (action.kind === "subheader" || item.type === "SubHeader") {
    return (
      <li className="pt-2 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
        {item.title}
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
        <FileItemRow
          title={displayTitle}
          href={`/courses/${courseId}/files/${action.fileId}`}
          showDownload={Boolean(needsManualDownload && file)}
          isDownloading={isDownloading}
          onDownload={
            file
              ? () => {
                  onDownloadFile(file);
                }
              : undefined
          }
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
