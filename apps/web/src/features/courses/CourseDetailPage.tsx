import {
  MODULO7_ORIGIN,
  classifyModuleItem,
  sanitizeExternalUrl,
  type CanvasConference,
  type CanvasCourseTab,
  type CanvasCourseUser,
  type CanvasFile,
  type CanvasModule,
  type CanvasModuleItem,
} from "@modulo7/shared";
import { ArrowUpRight } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useHeaderTitle } from "../../app/layout/AppShell.tsx";
import {
  canvasQueryKeys,
  courseAnnouncementsQueryOptions,
  courseCachedFileIdsQueryOptions,
  courseConferencesQueryOptions,
  courseDetailQueryOptions,
  courseFilesQueryOptions,
  courseFrontPageQueryOptions,
  courseModulesQueryOptions,
  coursePeopleQueryOptions,
  courseTabsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { useAutoDownloadLimitMb, usePat } from "../../lib/storage/preferences.ts";
import { useCachedImageUrl } from "../../lib/sync/imageCache.ts";
import { collectLinkedFileIds, downloadAndCacheFile } from "../../lib/sync/offlineSync.ts";
import { BackLink } from "../../ui/BackLink.tsx";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { ExternalRedirectCard } from "../../ui/ExternalRedirectCard.tsx";
import { SanitizedHtml } from "../../ui/SanitizedHtml.tsx";
import { ChevronDownIcon, ModuleItemIcon } from "./ModuleItemIcon.tsx";

type ConditionalCourseSection = "modules" | "announcements" | "people" | "conferences";
type CourseSection = "home" | ConditionalCourseSection;

const BYTES_PER_MEGABYTE = 1024 * 1024;

const CONDITIONAL_COURSE_SECTIONS: ReadonlyArray<{
  id: ConditionalCourseSection;
  label: string;
}> = [
  { id: "modules", label: "Módulos" },
  { id: "announcements", label: "Anuncios" },
  { id: "people", label: "Personas" },
  { id: "conferences", label: "Conferencias" },
];

function parseCourseSection(value: string | undefined): CourseSection | null {
  if (!value || value === "home") {
    return "home";
  }
  const normalized = value.toLowerCase();
  if (normalized === "home") {
    return "home";
  }
  if (CONDITIONAL_COURSE_SECTIONS.some((section) => section.id === normalized)) {
    return normalized as ConditionalCourseSection;
  }
  return null;
}

function getCourseSectionPath(courseId: number, section: CourseSection): string {
  return section === "home" ? `/courses/${courseId}` : `/courses/${courseId}/${section}`;
}

const ENROLLMENT_ROLE_PRIORITY: ReadonlyArray<{ type: string; label: string }> = [
  { type: "TeacherEnrollment", label: "Docente" },
  { type: "TaEnrollment", label: "Asistente" },
  { type: "DesignerEnrollment", label: "Diseñador" },
  { type: "StudentEnrollment", label: "Estudiante" },
  { type: "ObserverEnrollment", label: "Observador" },
];

function findAvailableTab(
  tabs: readonly CanvasCourseTab[] | undefined,
  sectionId: ConditionalCourseSection,
): CanvasCourseTab | undefined {
  return tabs?.find(
    (tab) =>
      tab.id.toLowerCase() === sectionId &&
      tab.hidden !== true &&
      tab.visibility !== "admins" &&
      tab.visibility !== "none",
  );
}

function getPersonRoleLabel(person: CanvasCourseUser): string | null {
  const enrollments = person.enrollments ?? [];
  for (const candidate of ENROLLMENT_ROLE_PRIORITY) {
    if (enrollments.some((enrollment) => enrollment.type === candidate.type)) {
      return candidate.label;
    }
  }
  return null;
}

function getConferenceStatusLabel(conference: CanvasConference): string {
  if (conference.ended_at) {
    return "Finalizada";
  }
  if (conference.started_at) {
    return "En curso";
  }
  return "Programada";
}

interface ModuleItemRowProps {
  courseId: number;
  item: CanvasModuleItem;
  filesById: Readonly<Record<number, CanvasFile>>;
  cachedFileIds: Readonly<Record<number, true>>;
  autoDownloadLimitBytes: number;
  downloadingFileId: number | null;
  onDownloadFile: (file: CanvasFile) => void;
}

function ModuleItemRow({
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
      const isCached = Boolean(cachedFileIds[action.fileId]);
      const needsManualDownload = Boolean(file && !isCached && file.size > autoDownloadLimitBytes);
      const isDownloading = downloadingFileId === action.fileId;

      return (
        <li className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] px-3 py-2.5 text-sm text-[var(--text-primary)]">
          <Link
            to={`/courses/${courseId}/files/${action.fileId}`}
            className="flex min-w-0 flex-1 items-center gap-2.5 font-medium transition hover:text-[var(--brand-secondary)]"
          >
            <ModuleItemIcon
              type={item.type}
              title={item.title}
              className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
            />
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
          </Link>
          {needsManualDownload && file ? (
            <button
              type="button"
              disabled={isDownloading}
              onClick={() => {
                onDownloadFile(file);
              }}
              className="shrink-0 rounded-lg border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--brand-secondary)] transition hover:border-[var(--brand-secondary)] disabled:opacity-60"
            >
              {isDownloading ? "Descargando..." : "Descargar"}
            </button>
          ) : null}
        </li>
      );
    }

    case "external_quiz":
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
}

function ModuleGroupCard({
  courseId,
  courseModule,
  isExpanded,
  onToggle,
  filesById,
  cachedFileIds,
  autoDownloadLimitBytes,
  downloadingFileId,
  onDownloadFile,
}: ModuleGroupCardProps) {
  const sortedItems = [...(courseModule.items ?? [])].sort((a, b) => a.position - b.position);
  const panelId = `course-module-panel-${courseModule.id}`;
  const itemsLabel = sortedItems.length === 1 ? "1 elemento" : `${sortedItems.length} elementos`;

  return (
    <Card>
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls={panelId}
        onClick={() => {
          onToggle(courseModule.id);
        }}
        className="flex w-full items-center justify-between gap-3 text-left"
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
        <div id={panelId} className="mt-3">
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
                />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </Card>
  );
}

function getPersonInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0 && !part.endsWith("."));
  if (parts.length === 0) {
    return "?";
  }
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${second}`.toUpperCase() || "?";
}

function PersonAvatar({ person }: { person: CanvasCourseUser }) {
  const resolvedAvatarUrl = useCachedImageUrl(person.avatar_url);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageFailed = Boolean(resolvedAvatarUrl && failedUrl === resolvedAvatarUrl);

  if (resolvedAvatarUrl && !imageFailed) {
    return (
      <img
        src={resolvedAvatarUrl}
        data-original-src={person.avatar_url ?? undefined}
        alt={person.name}
        loading="lazy"
        onError={() => {
          setFailedUrl(resolvedAvatarUrl);
        }}
        className="h-9 w-9 shrink-0 rounded-full border border-[var(--surface-border)] object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--surface-border)] bg-[var(--surface-elevated)] text-xs font-semibold text-[var(--text-secondary)]"
    >
      {getPersonInitials(person.name)}
    </span>
  );
}

export function CourseDetailPage() {
  const token = usePat() ?? "";
  const queryClient = useQueryClient();
  const autoDownloadLimitMb = useAutoDownloadLimitMb();
  const autoDownloadLimitBytes = autoDownloadLimitMb * BYTES_PER_MEGABYTE;
  const params = useParams();
  const navigate = useNavigate();
  const courseId = Number(params.courseId);
  const rawSection = params.section;
  const requestedSection = parseCourseSection(rawSection);
  const [expandedModuleIds, setExpandedModuleIds] = useState<Readonly<Record<number, true>>>({});
  const [downloadingFileId, setDownloadingFileId] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  function toggleModule(moduleId: number) {
    setExpandedModuleIds((prev) => {
      if (prev[moduleId]) {
        const next: Record<number, true> = {};
        for (const key of Object.keys(prev)) {
          const numericKey = Number(key);
          if (numericKey !== moduleId) {
            next[numericKey] = true;
          }
        }
        return next;
      }
      return { ...prev, [moduleId]: true };
    });
  }

  const courseQuery = useQuery(courseDetailQueryOptions(token, courseId));
  const frontPageQuery = useQuery(courseFrontPageQueryOptions(token, courseId));
  const tabsQuery = useQuery({
    ...courseTabsQueryOptions(token, courseId),
    enabled: Number.isFinite(courseId),
  });

  const visibleSections: ReadonlyArray<{ id: CourseSection; label: string }> = [
    { id: "home", label: "Inicio" },
    ...CONDITIONAL_COURSE_SECTIONS.filter((section) =>
      Boolean(findAvailableTab(tabsQuery.data, section.id)),
    ),
  ];

  const isRequestedSectionVisible =
    requestedSection !== null && visibleSections.some((section) => section.id === requestedSection);

  const currentSection: CourseSection = isRequestedSectionVisible ? requestedSection : "home";

  useEffect(() => {
    if (!Number.isFinite(courseId) || rawSection === undefined) {
      return;
    }

    if (requestedSection === null || requestedSection === "home") {
      void navigate(getCourseSectionPath(courseId, "home"), { replace: true });
      return;
    }

    if (!tabsQuery.isPending && !isRequestedSectionVisible) {
      void navigate(getCourseSectionPath(courseId, "home"), { replace: true });
      return;
    }

    if (rawSection !== requestedSection) {
      void navigate(getCourseSectionPath(courseId, requestedSection), { replace: true });
    }
  }, [
    courseId,
    isRequestedSectionVisible,
    navigate,
    rawSection,
    requestedSection,
    tabsQuery.isPending,
  ]);

  const peopleTab = findAvailableTab(tabsQuery.data, "people");
  const conferencesTab = findAvailableTab(tabsQuery.data, "conferences");

  const modulesQuery = useQuery({
    ...courseModulesQueryOptions(token, courseId),
    enabled: currentSection === "modules" && Number.isFinite(courseId),
  });
  const filesQuery = useQuery({
    ...courseFilesQueryOptions(token, courseId),
    enabled: currentSection === "modules" && Number.isFinite(courseId),
  });
  const cachedFileIdsQuery = useQuery({
    ...courseCachedFileIdsQueryOptions(courseId),
    enabled: currentSection === "modules" && Number.isFinite(courseId),
  });
  const announcementsQuery = useQuery({
    ...courseAnnouncementsQueryOptions(token, courseId),
    enabled: currentSection === "announcements" && Number.isFinite(courseId),
  });
  const peopleQuery = useQuery({
    ...coursePeopleQueryOptions(token, courseId),
    enabled: currentSection === "people" && Number.isFinite(courseId),
  });
  const conferencesQuery = useQuery({
    ...courseConferencesQueryOptions(token, courseId),
    enabled: currentSection === "conferences" && Number.isFinite(courseId),
  });

  useHeaderTitle(courseQuery.data?.name);

  async function handleManualDownload(file: CanvasFile) {
    setDownloadError(null);
    setDownloadingFileId(file.id);
    const result = await downloadAndCacheFile(token, courseId, file);
    setDownloadingFileId(null);

    if (!result.ok) {
      setDownloadError(
        result.error === "quota_exceeded"
          ? "Espacio insuficiente en el dispositivo. Puedes liberar espacio en Ajustes."
          : "No se pudo descargar el archivo. Intenta nuevamente.",
      );
      return;
    }

    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: canvasQueryKeys.courseCachedFileIds(courseId),
      }),
      queryClient.invalidateQueries({ queryKey: canvasQueryKeys.storageUsage() }),
    ]);
  }

  const sortedModules = [...(modulesQuery.data ?? [])].sort((a, b) => a.position - b.position);
  const courseFiles = filesQuery.data?.files ?? [];
  const filesForbidden = Boolean(filesQuery.data?.forbidden);

  const filesById: Record<number, CanvasFile> = {};
  for (const file of courseFiles) {
    filesById[file.id] = file;
  }

  const cachedFileIds: Record<number, true> = {};
  for (const id of cachedFileIdsQuery.data ?? []) {
    cachedFileIds[id] = true;
  }

  const linkedFileIds = collectLinkedFileIds(sortedModules);
  const unlinkedFiles = courseFiles.filter((file) => !linkedFileIds[file.id]);

  const peopleFallbackUrl = peopleTab?.full_url ?? `${MODULO7_ORIGIN}/courses/${courseId}/users`;
  const conferencesFallbackUrl =
    conferencesTab?.full_url ?? `${MODULO7_ORIGIN}/courses/${courseId}/conferences`;

  return (
    <section className="space-y-4">
      <div>
        <BackLink to="/" label="Mis materias" />
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Secciones del curso">
        {visibleSections.map((tab) => {
          const isSelected = currentSection === tab.id;
          return (
            <Link
              key={tab.id}
              to={getCourseSectionPath(courseId, tab.id)}
              role="tab"
              aria-selected={isSelected}
              className={`rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                isSelected
                  ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  : "border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--brand-secondary)]"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      {currentSection === "home" ? (
        frontPageQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando página principal...</p>
        ) : frontPageQuery.data?.body ? (
          <Card>
            <SanitizedHtml html={frontPageQuery.data.body} />
          </Card>
        ) : courseQuery.data?.public_description ? (
          <Card>
            <p className="text-sm leading-relaxed text-[var(--text-primary)]">
              {courseQuery.data.public_description}
            </p>
          </Card>
        ) : (
          <EmptyState title="Esta materia no tiene una página principal publicada" />
        )
      ) : null}

      {currentSection === "modules" ? (
        modulesQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando módulos...</p>
        ) : sortedModules.length === 0 ? (
          <EmptyState title="Este curso aún no tiene módulos publicados" />
        ) : (
          <div className="space-y-4">
            {downloadError ? (
              <Card className="border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs font-medium text-[var(--danger)]">
                <div role="alert">{downloadError}</div>
              </Card>
            ) : null}

            {sortedModules.map((courseModule) => (
              <ModuleGroupCard
                key={courseModule.id}
                courseId={courseId}
                courseModule={courseModule}
                isExpanded={Boolean(expandedModuleIds[courseModule.id])}
                onToggle={toggleModule}
                filesById={filesById}
                cachedFileIds={cachedFileIds}
                autoDownloadLimitBytes={autoDownloadLimitBytes}
                downloadingFileId={downloadingFileId}
                onDownloadFile={(file) => {
                  void handleManualDownload(file);
                }}
              />
            ))}

            {filesForbidden ? (
              <Card className="text-xs text-[var(--text-secondary)]">
                Los archivos adicionales del curso no disponibles por permisos restringidos del
                docente.
              </Card>
            ) : unlinkedFiles.length > 0 ? (
              <section
                aria-labelledby="unlinked-files-heading"
                className="space-y-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-4 shadow-xs"
              >
                <h3
                  id="unlinked-files-heading"
                  className="text-sm font-semibold text-[var(--text-primary)]"
                >
                  Otros archivos del curso
                </h3>
                <ul className="space-y-2">
                  {unlinkedFiles.map((file) => {
                    const isCached = Boolean(cachedFileIds[file.id]);
                    const needsManualDownload = !isCached;
                    const isDownloading = downloadingFileId === file.id;

                    return (
                      <li
                        key={file.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
                      >
                        <Link
                          to={`/courses/${courseId}/files/${file.id}`}
                          className="flex min-w-0 flex-1 items-center gap-2.5 font-medium transition hover:text-[var(--brand-secondary)]"
                        >
                          <ModuleItemIcon
                            type="File"
                            title={file.display_name}
                            className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                          />
                          <span className="min-w-0 flex-1 truncate">{file.display_name}</span>
                        </Link>
                        {needsManualDownload ? (
                          <button
                            type="button"
                            disabled={isDownloading}
                            onClick={() => {
                              void handleManualDownload(file);
                            }}
                            className="shrink-0 rounded-lg border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--brand-secondary)] transition hover:border-[var(--brand-secondary)] disabled:opacity-60"
                          >
                            {isDownloading ? "Descargando..." : "Descargar"}
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </div>
        )
      ) : null}

      {currentSection === "announcements" ? (
        announcementsQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando anuncios...</p>
        ) : (announcementsQuery.data?.length ?? 0) === 0 ? (
          <EmptyState title="No hay anuncios recientes en esta materia" />
        ) : (
          <div className="space-y-3">
            {announcementsQuery.data?.map((announcement) => (
              <Card key={announcement.id} className="space-y-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {announcement.title}
                  </h3>
                  {announcement.author?.display_name ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {announcement.author.display_name}
                    </p>
                  ) : null}
                </div>
                <SanitizedHtml html={announcement.message} />
              </Card>
            ))}
          </div>
        )
      ) : null}

      {currentSection === "people" ? (
        peopleQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando personas...</p>
        ) : peopleQuery.isError ? (
          <ExternalRedirectCard
            title="No se pudo cargar la lista de personas"
            description="Puedes consultar los integrantes directamente en Módulo 7."
            url={peopleFallbackUrl}
            actionLabel="Abrir Personas en Módulo 7"
          />
        ) : (peopleQuery.data?.length ?? 0) === 0 ? (
          <EmptyState title="No hay personas visibles en esta materia" />
        ) : (
          <div className="space-y-2.5">
            {peopleQuery.data?.map((person) => {
              const roleLabel = getPersonRoleLabel(person);
              return (
                <Card key={person.id} className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <PersonAvatar person={person} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {person.name}
                      </p>
                      {person.email ? (
                        <p className="truncate text-xs text-[var(--text-secondary)]">
                          {person.email}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {roleLabel ? (
                    <span className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
                      {roleLabel}
                    </span>
                  ) : null}
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {currentSection === "conferences" ? (
        conferencesQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando conferencias...</p>
        ) : conferencesQuery.isError ? (
          <ExternalRedirectCard
            title="No se pudieron cargar las conferencias"
            description="Puedes abrir la sección de conferencias directamente en Módulo 7."
            url={conferencesFallbackUrl}
            actionLabel="Abrir Conferencias en Módulo 7"
          />
        ) : (conferencesQuery.data?.length ?? 0) === 0 ? (
          <EmptyState title="No hay conferencias disponibles en esta materia" />
        ) : (
          <div className="space-y-3">
            {conferencesQuery.data?.map((conference) => {
              const conferenceUrl = sanitizeExternalUrl(
                conference.join_url ?? conference.url ?? conferencesFallbackUrl,
              );
              return (
                <Card key={conference.id} className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {conference.title}
                    </h3>
                    <span className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                      {getConferenceStatusLabel(conference)}
                    </span>
                  </div>
                  {conference.description ? (
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {conference.description}
                    </p>
                  ) : null}
                  <div>
                    <a
                      href={conferenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
                    >
                      <span>Abrir en Módulo 7</span>
                      <ArrowUpRight
                        weight="bold"
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0 text-[var(--brand-secondary)]"
                      />
                    </a>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : null}
    </section>
  );
}
