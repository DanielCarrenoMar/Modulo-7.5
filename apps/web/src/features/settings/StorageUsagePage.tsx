import { CaretDown, CaretUp, File, FilePdf, FileText, Image, Trash } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { storageUsageQueryOptions } from "../../lib/canvas/queries.ts";
import {
  clearAllFileDownloads,
  clearCourseFileDownloads,
  clearSingleStorageItem,
  type StoredFileStorageUsage,
} from "../../lib/storage/db.ts";
import { formatStorageBytes, formatStorageParts } from "./component/SettingsShared.tsx";

type StorageViewTab = "courses" | "files";

interface CategoryBreakdown {
  id: string;
  label: string;
  bytes: number;
  color: string;
}

const COURSE_AVATAR_COLORS = [
  "bg-blue-500",
  "bg-emerald-500",
  "bg-violet-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-cyan-500",
];

function getCourseInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "M7";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

function getCourseAvatarColor(courseId: number): string {
  return COURSE_AVATAR_COLORS[Math.abs(courseId) % COURSE_AVATAR_COLORS.length] ?? "bg-blue-500";
}

function classifyFileCategory(item: StoredFileStorageUsage): "documents" | "images" | "other" {
  const mime = item.mimeType.toLowerCase();
  if (item.kind === "image" || mime.startsWith("image/")) {
    return "images";
  }
  if (
    mime.includes("pdf") ||
    mime.includes("word") ||
    mime.includes("document") ||
    mime.includes("presentation") ||
    mime.includes("spreadsheet") ||
    mime.startsWith("text/")
  ) {
    return "documents";
  }
  return "other";
}

function renderFileTypeIcon(item: StoredFileStorageUsage) {
  const mime = item.mimeType.toLowerCase();
  if (item.kind === "image" || mime.startsWith("image/")) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
      >
        <Image weight="fill" className="h-4 w-4" />
      </span>
    );
  }
  if (mime.includes("pdf")) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400"
      >
        <FilePdf weight="fill" className="h-4 w-4" />
      </span>
    );
  }
  if (mime.includes("text") || mime.includes("word") || mime.includes("document")) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400"
      >
        <FileText weight="fill" className="h-4 w-4" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400"
    >
      <File weight="fill" className="h-4 w-4" />
    </span>
  );
}

function StorageDonutChart({
  totalBytes,
  categories,
}: {
  totalBytes: number;
  categories: readonly CategoryBreakdown[];
}) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const { value, unit } = formatStorageParts(totalBytes);
  const activeCategories = categories.filter((category) => category.bytes > 0);
  const segments =
    totalBytes > 0
      ? activeCategories.reduce<
          Array<{
            id: string;
            color: string;
            dashLength: number;
            dashOffset: number;
            nextOffset: number;
          }>
        >((acc, category) => {
          const prevOffset = acc.length > 0 ? acc[acc.length - 1]!.nextOffset : 0;
          const fraction = category.bytes / totalBytes;
          const arcLength = fraction * circumference;
          return [
            ...acc,
            {
              id: category.id,
              color: category.color,
              dashLength: Math.max(arcLength - 2, 2),
              dashOffset: -prevOffset,
              nextOffset: prevOffset + arcLength,
            },
          ];
        }, [])
      : [];

  return (
    <div className="relative mx-auto flex h-36 w-36 items-center justify-center">
      <svg viewBox="0 0 128 128" aria-hidden="true" className="h-full w-full -rotate-90">
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke="var(--surface-elevated)"
          strokeWidth="16"
        />
        {segments.map((segment) => (
          <circle
            key={segment.id}
            cx="64"
            cy="64"
            r={radius}
            fill="none"
            stroke={segment.color}
            strokeWidth="16"
            strokeDasharray={`${segment.dashLength} ${circumference}`}
            strokeDashoffset={segment.dashOffset}
          />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-2xl leading-none font-bold tracking-tight text-[var(--text-primary)]">
          {value}
        </span>
        <span className="mt-1 text-xs font-semibold text-[var(--text-secondary)]">{unit}</span>
      </div>
    </div>
  );
}

export function StorageUsagePage() {
  const queryClient = useQueryClient();
  const storageUsageQuery = useQuery(storageUsageQueryOptions());
  const storageUsage = storageUsageQuery.data?.courses ?? [];
  const [activeTab, setActiveTab] = useState<StorageViewTab>("courses");
  const [expandedCourseIds, setExpandedCourseIds] = useState<Record<number, boolean>>({});

  const totalStorageBytes = storageUsage.reduce((acc, item) => acc + item.totalBytes, 0);
  const allFiles: StoredFileStorageUsage[] = storageUsage
    .flatMap((course) => course.files)
    .sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name, "es"));

  const categoryTotals = allFiles.reduce(
    (acc, item) => {
      const bucket = classifyFileCategory(item);
      acc[bucket] += item.sizeBytes;
      return acc;
    },
    { documents: 0, images: 0, other: 0 },
  );

  const categories: CategoryBreakdown[] = [
    { id: "documents", label: "Documentos", bytes: categoryTotals.documents, color: "#3b82f6" },
    { id: "images", label: "Imágenes", bytes: categoryTotals.images, color: "#22c55e" },
    { id: "other", label: "Otros archivos", bytes: categoryTotals.other, color: "#f59e0b" },
  ];

  function toggleCourseExpanded(courseId: number) {
    setExpandedCourseIds((prev) => ({
      ...prev,
      [courseId]: !prev[courseId],
    }));
  }

  async function handleClearCourseDownloads(courseId: number) {
    await clearCourseFileDownloads(courseId);
    await queryClient.invalidateQueries({ queryKey: ["offline"] });
  }

  async function handleClearSingleFile(item: StoredFileStorageUsage) {
    await clearSingleStorageItem({
      kind: item.kind,
      fileId: item.fileId,
      imageUrl: item.imageUrl,
    });
    await queryClient.invalidateQueries({ queryKey: ["offline"] });
  }

  async function handleClearAllDownloads() {
    await clearAllFileDownloads();
    await queryClient.invalidateQueries({ queryKey: ["offline"] });
  }

  return (
    <section className="space-y-4">
      <div className="space-y-4 rounded-2xl border border-[var(--surface-border)]/80 bg-[var(--surface-card)] p-4 shadow-xs">
        <StorageDonutChart totalBytes={totalStorageBytes} categories={categories} />

        <div className="text-center">
          <h2 className="text-base font-bold text-[var(--text-primary)]">Uso de almacenamiento</h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {allFiles.length === 0
              ? "0 B — Sin descargas guardadas en este dispositivo."
              : `${allFiles.length} ${allFiles.length === 1 ? "archivo" : "archivos"} en ${storageUsage.length} ${storageUsage.length === 1 ? "materia" : "materias"}`}
          </p>
        </div>

        {totalStorageBytes > 0 ? (
          <>
            <ul className="divide-y divide-[var(--surface-border)]/60 border-t border-[var(--surface-border)]/60 pt-1">
              {categories
                .filter((category) => category.bytes > 0)
                .map((category) => {
                  const pct = Math.round((category.bytes / totalStorageBytes) * 100);
                  const pctLabel = pct < 1 ? "<1%" : `${pct}%`;
                  return (
                    <li
                      key={category.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: category.color }}
                        />
                        <span className="font-medium text-[var(--text-primary)]">
                          {category.label}
                        </span>
                        <span className="text-xs font-semibold text-[var(--text-secondary)]">
                          {pctLabel}
                        </span>
                      </span>
                      <span className="font-semibold text-[var(--brand-secondary)]">
                        {formatStorageBytes(category.bytes)}
                      </span>
                    </li>
                  );
                })}
            </ul>

            <button
              type="button"
              onClick={() => {
                void handleClearAllDownloads();
              }}
              className="w-full rounded-full bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
            >
              Borrar todas las descargas · {formatStorageBytes(totalStorageBytes)}
            </button>
          </>
        ) : null}
      </div>

      <p className="px-2 text-xs leading-relaxed text-[var(--text-secondary)]">
        Los archivos permanecen en Módulo 7 y podrás volver a descargarlos cuando los necesites.
      </p>

      {storageUsage.length > 0 ? (
        <div className="space-y-3">
          <div
            role="tablist"
            aria-label="Vista de uso de almacenamiento"
            className="grid grid-cols-2 gap-1 rounded-full border border-[var(--surface-border)]/80 bg-[var(--surface-card)] p-1 shadow-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "courses"}
              onClick={() => {
                setActiveTab("courses");
              }}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "courses"
                  ? "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Por materia
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "files"}
              onClick={() => {
                setActiveTab("files");
              }}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "files"
                  ? "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Todos los archivos
            </button>
          </div>

          {activeTab === "courses" ? (
            <div
              data-testid="storage-courses-list"
              className="divide-y divide-[var(--surface-border)]/60 overflow-hidden rounded-2xl border border-[var(--surface-border)]/80 bg-[var(--surface-card)] shadow-xs"
            >
              {storageUsage.map((entry) => {
                const isExpanded = Boolean(expandedCourseIds[entry.courseId]);
                return (
                  <div key={entry.courseId}>
                    <div className="flex items-center gap-2 px-3.5 py-3">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => {
                          toggleCourseExpanded(entry.courseId);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${getCourseAvatarColor(entry.courseId)}`}
                        >
                          {getCourseInitials(entry.courseName)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">
                            {entry.courseName}
                          </span>
                          <span className="block text-xs text-[var(--text-secondary)]">
                            {entry.fileCount} {entry.fileCount === 1 ? "archivo" : "archivos"}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-semibold text-[var(--brand-secondary)]">
                          {formatStorageBytes(entry.totalBytes)}
                        </span>
                        {isExpanded ? (
                          <CaretUp
                            weight="bold"
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                          />
                        ) : (
                          <CaretDown
                            weight="bold"
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                          />
                        )}
                      </button>

                      <button
                        type="button"
                        aria-label={`Borrar descargas de ${entry.courseName}`}
                        title={`Borrar descargas de ${entry.courseName}`}
                        onClick={() => {
                          void handleClearCourseDownloads(entry.courseId);
                        }}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--danger)] transition hover:bg-[var(--danger-soft)]"
                      >
                        <Trash weight="regular" aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </div>

                    {isExpanded ? (
                      <div className="border-t border-[var(--surface-border)]/50 bg-[var(--surface-elevated)]/40 px-3.5 py-2">
                        <ul
                          data-testid={`storage-course-files-${entry.courseId}`}
                          className="divide-y divide-[var(--surface-border)]/50"
                        >
                          {entry.files.map((file) => (
                            <li
                              key={file.id}
                              className="flex items-center justify-between gap-2.5 py-2"
                            >
                              {renderFileTypeIcon(file)}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                                  {file.name}
                                </p>
                                <p className="text-[11px] font-medium text-[var(--brand-secondary)]">
                                  {formatStorageBytes(file.sizeBytes)}
                                </p>
                              </div>
                              <button
                                type="button"
                                aria-label={`Borrar ${file.name}`}
                                onClick={() => {
                                  void handleClearSingleFile(file);
                                }}
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                              >
                                <Trash
                                  weight="regular"
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5"
                                />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <ul
              data-testid="storage-all-files-list"
              className="divide-y divide-[var(--surface-border)]/60 overflow-hidden rounded-2xl border border-[var(--surface-border)]/80 bg-[var(--surface-card)] shadow-xs"
            >
              {allFiles.map((file) => (
                <li key={file.id} className="flex items-center justify-between gap-2.5 px-4 py-3">
                  {renderFileTypeIcon(file)}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {file.name}
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {file.courseName}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-[var(--brand-secondary)]">
                    {formatStorageBytes(file.sizeBytes)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Borrar ${file.name}`}
                    onClick={() => {
                      void handleClearSingleFile(file);
                    }}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                  >
                    <Trash weight="regular" aria-hidden="true" className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
