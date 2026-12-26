import {
  classifyModuleItem,
  formatCalendarDueDate,
  MODULO7_ORIGIN,
  prependCalendarDaysRemaining,
  sanitizeExternalUrl,
  type CanvasAssignment,
  type CanvasConference,
  type CanvasCourseTab,
  type CanvasFile,
  type CanvasModule,
} from "@modulo7/shared";
import {
  ArrowUpRight,
  Books,
  CalendarX,
  CheckSquare,
  DownloadSimple,
  House,
  Megaphone,
  Palette,
  Star,
  Users,
  VideoCamera,
} from "@phosphor-icons/react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Link, useNavigate, useParams } from "react-router";
import { type HeaderMenuAction } from "../../app/layout/AppShell.tsx";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { isCanvasApiError } from "../../lib/canvas/errors.ts";
import {
  GOOGLE_NOTEBOOK_SCOPE,
  googleSession,
  hasGoogleScope,
  useGoogleSession,
} from "../../lib/auth/googleSession.ts";
import { driveRepository } from "../../lib/external/drive/driveRepository.ts";
import { notebookRepository, type CreateGeminiNotebookResult } from "./notebookRepository.ts";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import { getStoredFileBlob, getStoredFilesForCourses } from "../../lib/sync/db.ts";
import { getErrorMessage, toast } from "../../lib/ui/toast/toastStore.ts";
import {
  fetchCourseCachedFileIds,
  fetchCourseFiles,
  fetchCourseModules,
  invalidateCourseCachedFileIds,
  useCourseDetail,
  useCourseFiles,
  useCourseModules,
  useCoursePeople,
  useFavoriteCourses,
  useUserColors,
} from "../../lib/canvas/canvasService.ts";
import { invalidateStorageUsage } from "../../lib/canvas/storageService.ts";
import {
  revalidateCourseDetail,
  useCourseAnnouncements,
  useCourseAssignments,
  useCourseCachedFileIds,
  useCourseConferences,
  useCourseFrontPage,
  useCourseTabs,
  useToggleFavoriteCourseMutation,
  useUpdateCourseColorMutation,
} from "./coursesService.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import {
  clearCourseExpandedModules,
  reconcileCourseExpandedModules,
  toggleCourseExpandedModule,
} from "../../lib/ui/preferences/preferencesService.ts";
import {
  useAutoDownloadLimitMb,
  useCourseColorsPreference,
  useExpandedModules,
} from "../../lib/ui/preferences/preferencesStore.ts";
import { collectLinkedFileIds, downloadAndCacheFile } from "../../lib/sync/fileSync.ts";
import { Button } from "../../component/Button.tsx";
import { Card } from "../../component/Card.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PullToRefresh } from "../../component/PullToRefresh.tsx";
import {
  NotebookExportModal,
  type NotebookModalFileItem,
  type NotebookModalModuleGroup,
} from "./component/NotebookExportModal.tsx";
import { ModuleItemIcon } from "../../component/ModuleItemIcon.tsx";
import { PersonCard } from "../../component/PersonCard.tsx";
import { formatFileTitleWithExtension } from "../../lib/domain/fileHelpers.ts";
import {
  buildCourseHeaderGradient,
  isLightCourseColor,
  resolveCourseColor,
} from "../../lib/domain/courseVisuals.ts";
import { PaletteColorPickerModal } from "../settings/appearance/component/PaletteColorPickerModal.tsx";
import { CourseAbsencesModal } from "./component/CourseAbsencesModal.tsx";
import { ExternalRedirectCard } from "./component/ExternalRedirectCard.tsx";
import { ModuleGroupCard } from "./component/ModuleGroupCard.tsx";
import { SelectableModuleFileRow } from "./component/ModuleItemRow.tsx";
import { ModuleSelectionBar } from "./component/ModuleSelectionBar.tsx";
import { SanitizedHtml } from "./component/SanitizedHtml.tsx";
import { ShareModuleFilesModal } from "./component/ShareModuleFilesModal.tsx";
import {
  computeSelectionTotals,
  getCachedPdfPageCount,
  isPdfFile,
} from "./moduleSelectionUtils.ts";
import { useCourseSectionSwipe } from "./useCourseSectionSwipe.ts";

type ConditionalCourseSection = "modules" | "announcements" | "people" | "conferences";
type CourseSection = "home" | ConditionalCourseSection | "deliverables";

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
  if (normalized === "deliverables" || normalized === "entregables") {
    return "deliverables";
  }
  return null;
}

function getCourseSectionPath(courseId: number, section: CourseSection): string {
  return section === "home" ? `/courses/${courseId}` : `/courses/${courseId}/${section}`;
}

function renderSectionTabIcon(section: CourseSection) {
  const iconProps = {
    weight: "bold" as const,
    "aria-hidden": true as const,
    className: "h-4 w-4 shrink-0",
  };
  switch (section) {
    case "home":
      return <House {...iconProps} />;
    case "modules":
      return <Books {...iconProps} />;
    case "announcements":
      return <Megaphone {...iconProps} />;
    case "people":
      return <Users {...iconProps} />;
    case "conferences":
      return <VideoCamera {...iconProps} />;
    case "deliverables":
      return <CheckSquare {...iconProps} />;
  }
}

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

function getConferenceStatusLabel(conference: CanvasConference): string {
  if (conference.ended_at) {
    return "Finalizada";
  }
  if (conference.started_at) {
    return "En curso";
  }
  return "Programada";
}

function parseOptionalTimestamp(value?: string | null): number | null {
  if (!value) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isActiveDeliverable(assignment: CanvasAssignment, nowMs: number): boolean {
  if (assignment.published === false) {
    return false;
  }

  if (
    assignment.submission_types &&
    assignment.submission_types.length > 0 &&
    assignment.submission_types.every((type) => type === "none" || type === "not_graded")
  ) {
    return false;
  }

  const unlockMs = parseOptionalTimestamp(assignment.unlock_at);
  if (unlockMs !== null && unlockMs > nowMs) {
    return false;
  }

  const lockMs = parseOptionalTimestamp(assignment.lock_at);
  if (lockMs !== null && lockMs <= nowMs) {
    return false;
  }

  const dueMs = parseOptionalTimestamp(assignment.due_at);
  if (dueMs !== null && dueMs < nowMs && lockMs === null) {
    return false;
  }

  return true;
}

function StarSlashIcon({ size = 18 }: { size?: number }) {
  const maskId = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect width="256" height="256" fill="white" />
          <line
            x1="40"
            y1="40"
            x2="216"
            y2="216"
            stroke="black"
            strokeWidth="44"
            strokeLinecap="round"
          />
        </mask>
      </defs>
      <path
        d="M243,96a20.33,20.33,0,0,0-17.74-14l-56.59-4.57L146.83,24.62a20.36,20.36,0,0,0-37.66,0L87.35,77.44,30.76,82A20.45,20.45,0,0,0,19.1,117.88l43.18,37.24-13.2,55.7A20.37,20.37,0,0,0,79.57,233L128,203.19,176.43,233a20.39,20.39,0,0,0,30.49-22.15l-13.2-55.7,43.18-37.24A20.43,20.43,0,0,0,243,96ZM172.53,141.7a12,12,0,0,0-3.84,11.86L181.58,208l-47.29-29.08a12,12,0,0,0-12.58,0L74.42,208l12.89-54.4a12,12,0,0,0-3.84-11.86L41.2,105.24l55.4-4.47a12,12,0,0,0,10.13-7.38L128,41.89l21.27,51.5a12,12,0,0,0,10.13,7.38l55.4,4.47Z"
        fill="currentColor"
        mask={`url(#${maskId})`}
      />
      <line
        x1="44"
        y1="44"
        x2="212"
        y2="212"
        stroke="currentColor"
        strokeWidth="24"
        strokeLinecap="round"
      />
    </svg>
  );
}

function getActiveDeliverables(
  assignments: readonly CanvasAssignment[] | undefined,
  nowMs: number,
): CanvasAssignment[] {
  if (!assignments) {
    return [];
  }

  return assignments
    .filter((assignment) => isActiveDeliverable(assignment, nowMs))
    .sort((left, right) => {
      const leftDue = parseOptionalTimestamp(left.due_at);
      const rightDue = parseOptionalTimestamp(right.due_at);
      if (leftDue !== null && rightDue !== null && leftDue !== rightDue) {
        return leftDue - rightDue;
      }
      if (leftDue !== null && rightDue === null) {
        return -1;
      }
      if (leftDue === null && rightDue !== null) {
        return 1;
      }
      return left.name.localeCompare(right.name);
    });
}

function getDeliverableStatusLabel(assignment: CanvasAssignment): string {
  const state = assignment.submission?.workflow_state;
  if (state === "graded") {
    return "Calificado";
  }
  if (state === "submitted" || state === "pending_review" || assignment.submission?.submitted_at) {
    return "Entregado";
  }
  return "Pendiente";
}

function formatDeliverableDueDate(dueAt: string | null, nowMs: number): string {
  if (!dueAt) {
    return "Sin fecha límite";
  }
  const formatted = formatCalendarDueDate(dueAt);
  if (!formatted) {
    return "Sin fecha límite";
  }
  return prependCalendarDaysRemaining(formatted, dueAt, nowMs);
}

export function CourseDetailPage() {
  const token = usePat() ?? "";
  const autoDownloadLimitMb = useAutoDownloadLimitMb();
  const autoDownloadLimitBytes = autoDownloadLimitMb * BYTES_PER_MEGABYTE;
  const params = useParams();
  const navigate = useNavigate();
  const courseId = Number(params.courseId);
  const rawSection = params.section;
  const requestedSection = parseCourseSection(rawSection);
  const expandedModuleIds = useExpandedModules(courseId);
  const [downloadingFileId, setDownloadingFileId] = useState<number | null>(null);
  const driveSession = useGoogleSession();
  const [isPreparingNotebookModal, setIsPreparingNotebookModal] = useState(false);
  const [isNotebookModalOpen, setIsNotebookModalOpen] = useState(false);
  const [notebookModalGroups, setNotebookModalGroups] = useState<NotebookModalModuleGroup[]>([]);
  const [isExportingNotebook, setIsExportingNotebook] = useState(false);
  const [notebookInitialSelectedIds, setNotebookInitialSelectedIds] = useState<
    number[] | undefined
  >(undefined);
  const [notebookExportResult, setNotebookExportResult] =
    useState<CreateGeminiNotebookResult | null>(null);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedFileIds, setSelectedFileIds] = useState<Record<number, true>>({});
  const [filePageCounts, setFilePageCounts] = useState<Record<number, number | null>>({});
  const [isShareFilesModalOpen, setIsShareFilesModalOpen] = useState(false);

  const handleOpenNotebookModal = useCallback(
    async (preselectedIds?: readonly number[]): Promise<void> => {
      if (!driveSession) {
        toast.error("Se requiere vincular una cuenta de Google.");
        navigate("/settings/google-drive");
        return;
      }

      if (preselectedIds && preselectedIds.length > notebookRepository.maxExportFiles) {
        toast.info(
          `Notebook permite hasta ${notebookRepository.maxExportFiles} archivos. Se preseleccionaron los primeros ${notebookRepository.maxExportFiles}.`,
        );
      }

      setIsPreparingNotebookModal(true);
      try {
      const validSession = await googleSession.ensureValid();
      if (!validSession) {
        toast.error(
          "Tu sesión de Google expiró. Vuelve a iniciar sesión en Ajustes → Servicios de Google.",
        );
        return;
      }

      const [storedFiles, remoteFilesResult, cachedIds, modules] = await Promise.all([
        getStoredFilesForCourses([courseId]),
        token
          ? fetchCourseFiles(token, courseId).catch(() => ({
              files: [] as CanvasFile[],
              forbidden: false,
            }))
          : Promise.resolve({ files: [] as CanvasFile[], forbidden: false }),
        fetchCourseCachedFileIds(courseId).catch(() => [] as number[]),
        token
          ? fetchCourseModules(token, courseId).catch(() => [] as CanvasModule[])
          : Promise.resolve([] as CanvasModule[]),
      ]);

      const cachedIdSet = new Set(cachedIds);
      const mergedById = new Map<number, CanvasFile>();
      for (const file of storedFiles) {
        mergedById.set(file.id, file);
      }
      for (const file of remoteFilesResult.files) {
        mergedById.set(file.id, file);
      }

      const sortedCourseModules = [...modules].sort((a, b) => a.position - b.position);
      const assignedFileIds = new Set<number>();
      const groups: NotebookModalModuleGroup[] = [];

      for (const courseModule of sortedCourseModules) {
        const sortedItems = [...(courseModule.items ?? [])].sort((a, b) => a.position - b.position);
        const moduleFiles: NotebookModalFileItem[] = [];
        const seenInModule = new Set<number>();

        for (const item of sortedItems) {
          const action = classifyModuleItem(item, courseId);
          if (action.kind !== "in_app_file" || seenInModule.has(action.fileId)) {
            continue;
          }
          const file = mergedById.get(action.fileId);
          if (!file) {
            continue;
          }
          seenInModule.add(action.fileId);
          assignedFileIds.add(action.fileId);
          moduleFiles.push({
            file,
            isCached: cachedIdSet.has(file.id),
          });
        }

        if (moduleFiles.length > 0) {
          groups.push({
            id: `module-${courseModule.id}`,
            moduleId: courseModule.id,
            title: courseModule.name,
            files: moduleFiles,
          });
        }
      }

      const unlinkedFiles: NotebookModalFileItem[] = Array.from(mergedById.values())
        .filter((file) => !assignedFileIds.has(file.id))
        .map((file) => ({
          file,
          isCached: cachedIdSet.has(file.id),
        }));

      if (unlinkedFiles.length > 0) {
        groups.push({
          id: "unlinked-files",
          title: groups.length > 0 ? "Otros archivos" : "Archivos del curso",
          files: unlinkedFiles,
        });
      }

      setNotebookInitialSelectedIds(preselectedIds ? [...preselectedIds] : undefined);
      setNotebookModalGroups(groups);
      setIsNotebookModalOpen(true);
    } catch (error) {
      const message = getErrorMessage(error, "No se pudieron cargar los archivos del curso.");
      toast.error(message);
    } finally {
      setIsPreparingNotebookModal(false);
    }
  }, [courseId, driveSession, navigate, token]);

  async function startNotebookPermissionFlow(): Promise<void> {
    try {
      const url = await googleSession.fetchAuthUrl(undefined, { includeNotebook: true });
      toast.info("Se requiere permiso adicional de Gemini Notebook. Redirigiendo a Google...");
      window.location.assign(url);
    } catch {
      toast.error("No se pudo iniciar la autorización de Gemini Notebook con Google.");
    }
  }

  async function handleConfirmExportToNotebook(
    selectedFiles: CanvasFile[],
    notebookName: string,
  ): Promise<void> {
    const validSession = await googleSession.ensureValid();
    if (!validSession) {
      toast.error(
        "Tu sesión de Google expiró. Vuelve a iniciar sesión en Ajustes → Servicios de Google.",
      );
      setIsNotebookModalOpen(false);
      return;
    }

    if (
      !notebookRepository.isWorkspaceGoogleAccount(validSession.email) &&
      validSession.scope &&
      !hasGoogleScope(validSession, GOOGLE_NOTEBOOK_SCOPE)
    ) {
      setIsNotebookModalOpen(false);
      await startNotebookPermissionFlow();
      return;
    }

    setIsExportingNotebook(true);
    try {
      const courseName = courseQuery.data?.name ?? `Curso ${courseId}`;
      const sourceFiles = await Promise.all(
        selectedFiles.map(async (file) => {
          const displayName = file.display_name || file.filename || `Archivo ${file.id}`;
          let cachedBlob = await getStoredFileBlob(file.id);
          if (!cachedBlob && token && file.url) {
            const downloadResult = await downloadAndCacheFile(token, courseId, file).catch(
              () => null,
            );
            if (downloadResult?.ok) {
              cachedBlob = await getStoredFileBlob(file.id);
            }
          }
          return {
            id: file.id,
            name: displayName,
            mimeType: file["content-type"] || "application/octet-stream",
            content: cachedBlob?.blob ?? `Referencia de archivo: ${displayName} (${courseName})`,
          };
        }),
      );

      const result = await notebookRepository.exportCourseToGeminiNotebook({
        courseId,
        courseName,
        notebookName,
        files: sourceFiles,
        onWorkspaceFallback: () => {
          setIsNotebookModalOpen(false);
          toast.error(
            "Sin permisos de la institución no se puede crear directamente el cuaderno, subiendo a Drive y pasando link en su lugar.",
          );
          return driveRepository.exportCourseToNotebook({
            courseId,
            courseName,
            notebookUrl: notebookRepository.workspaceCreatingUrl,
            files: sourceFiles,
          });
        },
      });
      setNotebookExportResult(result);
      setIsNotebookModalOpen(false);
      if (result.mode === "drive-fallback") {
        window.open(result.notebookUrl, "_blank", "noopener,noreferrer");
        const uploaded = result.uploadedCount ?? result.fileCount;
        const reused = result.reusedCount ?? 0;
        if (uploaded === 0) {
          toast.info(
            `Los ${reused} documento${reused === 1 ? "" : "s"} ya estaban sincronizados en Google Drive ("${result.notebookName}").`,
          );
        } else if (reused > 0) {
          toast.info(
            `Se subieron ${uploaded} documento${uploaded === 1 ? "" : "s"} nuevos y se reutilizaron ${reused} ya sincronizados en Google Drive ("${result.notebookName}").`,
          );
        } else {
          toast.info(
            `Cuenta empresarial detectada: se subieron ${uploaded} fuente${uploaded === 1 ? "" : "s"} a Google Drive ("${result.notebookName}").`,
          );
        }
      } else if (result.failedCount > 0) {
        toast.info(
          `Cuaderno creado con ${result.fileCount} fuentes (${result.failedCount} no se pudieron subir).`,
        );
      }
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "INSUFFICIENT_NOTEBOOK_SCOPE" &&
        !notebookRepository.isWorkspaceGoogleAccount(validSession.email)
      ) {
        setIsNotebookModalOpen(false);
        await startNotebookPermissionFlow();
        return;
      }
      const message = getErrorMessage(error, "No se pudo crear el cuaderno en Gemini Notebook.");
      toast.error(message);
    } finally {
      setIsExportingNotebook(false);
    }
  }

  function toggleModule(moduleId: number) {
    void toggleCourseExpandedModule(courseId, moduleId, token);
  }

  const courseQuery = useCourseDetail(token, courseId);
  const frontPageQuery = useCourseFrontPage(token, courseId);
  const tabsQuery = useCourseTabs(token, courseId, {
    enabled: Number.isFinite(courseId),
  });
  const assignmentsQuery = useCourseAssignments(token, courseId, {
    enabled: Number.isFinite(courseId),
  });

  const [nowMs] = useState(() => Date.now());
  const activeDeliverables = getActiveDeliverables(assignmentsQuery.data, nowMs);
  const hasModulesTab = Boolean(findAvailableTab(tabsQuery.data, "modules"));
  const hasAnnouncementsTab = Boolean(findAvailableTab(tabsQuery.data, "announcements"));
  const peopleTab = findAvailableTab(tabsQuery.data, "people");
  const shouldProbePeople = tabsQuery.isSuccess && !peopleTab;

  const peopleQuery = useCoursePeople(token, courseId, {
    enabled: Number.isFinite(courseId) && (requestedSection === "people" || shouldProbePeople),
  });
  const announcementsQuery = useCourseAnnouncements(token, courseId, {
    enabled: Number.isFinite(courseId) && hasAnnouncementsTab,
  });

  const hasPeopleAccess =
    Boolean(peopleTab) || (peopleQuery.isSuccess && (peopleQuery.data?.length ?? 0) > 0);
  const hasAnnouncements = (announcementsQuery.data?.length ?? 0) > 0;

  const visibleSections: ReadonlyArray<{ id: CourseSection; label: string }> = [
    { id: "home", label: "Inicio" },
    ...CONDITIONAL_COURSE_SECTIONS.filter((section) => {
      if (section.id === "people") {
        return false;
      }
      if (section.id === "announcements") {
        return hasAnnouncementsTab && hasAnnouncements;
      }
      return Boolean(findAvailableTab(tabsQuery.data, section.id));
    }),
    ...(activeDeliverables.length > 0
      ? [{ id: "deliverables" as const, label: "Pendientes" }]
      : []),
    ...(hasPeopleAccess ? [{ id: "people" as const, label: "Personas" }] : []),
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

    const isSectionAvailabilityPending =
      requestedSection === "deliverables"
        ? assignmentsQuery.isPending
        : requestedSection === "people"
          ? tabsQuery.isPending || (!peopleTab && peopleQuery.isPending)
          : requestedSection === "announcements"
            ? tabsQuery.isPending || (hasAnnouncementsTab && announcementsQuery.isPending)
            : tabsQuery.isPending;

    if (!isSectionAvailabilityPending && !isRequestedSectionVisible) {
      void navigate(getCourseSectionPath(courseId, "home"), { replace: true });
      return;
    }

    if (rawSection !== requestedSection) {
      void navigate(getCourseSectionPath(courseId, requestedSection), { replace: true });
    }
  }, [
    announcementsQuery.isPending,
    assignmentsQuery.isPending,
    courseId,
    hasAnnouncementsTab,
    isRequestedSectionVisible,
    navigate,
    peopleQuery.isPending,
    peopleTab,
    rawSection,
    requestedSection,
    tabsQuery.isPending,
  ]);

  const conferencesTab = findAvailableTab(tabsQuery.data, "conferences");

  const modulesQuery = useCourseModules(token, courseId, {
    enabled: currentSection === "modules" && Number.isFinite(courseId),
  });
  const filesQuery = useCourseFiles(token, courseId, {
    enabled: currentSection === "modules" && Number.isFinite(courseId),
  });
  const cachedFileIdsQuery = useCourseCachedFileIds(courseId, {
    enabled: currentSection === "modules" && Number.isFinite(courseId),
  });
  const conferencesQuery = useCourseConferences(token, courseId, {
    enabled: currentSection === "conferences" && Number.isFinite(courseId),
  });
  const favoritesQuery = useFavoriteCourses(token);
  const colorsQuery = useUserColors(token);
  const localCourseColors = useCourseColorsPreference();
  const toggleFavoriteMutation = useToggleFavoriteCourseMutation(token);
  const updateCourseColorMutation = useUpdateCourseColorMutation(token);
  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const [isAbsencesModalOpen, setIsAbsencesModalOpen] = useState(false);

  const isCourseFavorite = favoritesQuery.data
    ? favoritesQuery.data.some((item) => item.id === courseId)
    : Boolean(courseQuery.data?.is_favorite);
  const currentCourseColor = resolveCourseColor(
    courseId,
    colorsQuery.data?.custom_colors,
    localCourseColors,
  );

  const headerActions = useMemo<readonly HeaderMenuAction[]>(() => {
    if (!Number.isFinite(courseId) || courseId <= 0) {
      return [];
    }
    return [
      {
        id: "toggle-favorite",
        label: isCourseFavorite ? "Quitar de favoritos" : "Marcar como favorita",
        icon: isCourseFavorite ? <StarSlashIcon size={18} /> : <Star size={18} weight="bold" />,
        disabled: !courseQuery.data || toggleFavoriteMutation.isPending,
        onSelect: () => {
          if (!courseQuery.data) {
            return;
          }
          toggleFavoriteMutation.mutate({
            course: courseQuery.data,
            nextFavorite: !isCourseFavorite,
          });
        },
      },
      {
        id: "course-absences",
        label: "Faltas",
        icon: <CalendarX size={18} weight="bold" />,
        onSelect: () => {
          setIsAbsencesModalOpen(true);
        },
      },
      {
        id: "export-notebook",
        label: isExportingNotebook ? "Creando cuaderno..." : "Exportar a Notebook",
        icon: <DownloadSimple size={18} weight="bold" />,
        disabled: isPreparingNotebookModal || isExportingNotebook,
        onSelect: () => {
          void handleOpenNotebookModal();
        },
      },
      {
        id: "change-color",
        label: "Cambiar color",
        icon: <Palette size={18} weight="bold" />,
        disabled: updateCourseColorMutation.isPending,
        onSelect: () => {
          setIsColorPickerOpen(true);
        },
      },
    ];
  // oxlint-disable-next-line react/preserve-manual-memoization
  }, [
    courseId,
    courseQuery.data,
    handleOpenNotebookModal,
    isCourseFavorite,
    isExportingNotebook,
    isPreparingNotebookModal,
    toggleFavoriteMutation,
    updateCourseColorMutation.isPending,
  ]);

  useEffect(() => {
    if (!Number.isFinite(courseId)) {
      return;
    }

    if (modulesQuery.isSuccess && modulesQuery.data) {
      void reconcileCourseExpandedModules(
        courseId,
        modulesQuery.data.map((courseModule) => courseModule.id),
        token,
      );
      return;
    }

    const accessError = [courseQuery.error, modulesQuery.error].find(
      (error) =>
        isCanvasApiError(error) && (error.kind === "forbidden" || error.kind === "not_found"),
    );
    if (accessError) {
      void clearCourseExpandedModules(courseId, token);
      return;
    }

    if (tabsQuery.isSuccess && !hasModulesTab) {
      void clearCourseExpandedModules(courseId, token);
    }
  }, [
    courseId,
    courseQuery.error,
    hasModulesTab,
    modulesQuery.data,
    modulesQuery.error,
    modulesQuery.isSuccess,
    tabsQuery.isSuccess,
    token,
  ]);

  async function handleManualDownload(file: CanvasFile) {
    setDownloadingFileId(file.id);
    const result = await downloadAndCacheFile(token, courseId, file);
    setDownloadingFileId(null);

    if (!result.ok) {
      toast.error(
        result.error === "quota_exceeded"
          ? "Espacio insuficiente en el dispositivo. Puedes liberar espacio en Ajustes."
          : "No se pudo descargar el archivo. Intenta nuevamente.",
      );
      return;
    }

    await Promise.all([invalidateCourseCachedFileIds(courseId), invalidateStorageUsage()]);
  }

  const sortedModules = [...(modulesQuery.data ?? [])].sort((a, b) => a.position - b.position);
  const courseFiles = filesQuery.data?.files ?? [];
  const filesForbidden = Boolean(filesQuery.data?.forbidden);

  const filesById: Record<number, CanvasFile> = {};
  for (const file of courseFiles) {
    filesById[file.id] = file;
  }

  const cachedFileIds = useMemo<Record<number, true>>(() => {
    const map: Record<number, true> = {};
    for (const id of cachedFileIdsQuery.data ?? []) {
      map[id] = true;
    }
    return map;
  }, [cachedFileIdsQuery.data]);

  const linkedFileIds = collectLinkedFileIds(sortedModules);
  const unlinkedFiles = courseFiles.filter((file) => !linkedFileIds[file.id]);
  const allModuleSectionFiles = useMemo(() => {
    const rawFiles = filesQuery.data?.files;
    if (!rawFiles || rawFiles.length === 0) {
      return [] as CanvasFile[];
    }
    const map = new Map<number, CanvasFile>();
    for (const file of rawFiles) {
      map.set(file.id, file);
    }
    return Array.from(map.values());
  }, [filesQuery.data?.files]);

  const selectedFilesList = useMemo(
    () => allModuleSectionFiles.filter((file) => Boolean(selectedFileIds[file.id])),
    [allModuleSectionFiles, selectedFileIds],
  );
  const selectionTotals = useMemo(
    () => computeSelectionTotals(selectedFilesList, filePageCounts),
    [filePageCounts, selectedFilesList],
  );

  const handleEnterSelectionMode = useCallback((fileId: number) => {
    setIsSelectionMode(true);
    setSelectedFileIds((prev) => ({ ...prev, [fileId]: true }));
  }, []);

  const handleToggleFileSelection = useCallback(
    (fileId: number) => {
      if (selectedFileIds[fileId]) {
        const next = { ...selectedFileIds };
        delete next[fileId];
        setSelectedFileIds(next);
        if (Object.keys(next).length === 0) {
          setIsSelectionMode(false);
          setIsShareFilesModalOpen(false);
        }
        return;
      }
      setSelectedFileIds((prev) => ({ ...prev, [fileId]: true }));
    },
    [selectedFileIds],
  );

  const handleClearSelection = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedFileIds({});
    setIsShareFilesModalOpen(false);
  }, []);

  const effectiveSelectionMode = currentSection === "modules" && isSelectionMode;
  const scannedPdfIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (!effectiveSelectionMode) {
      return;
    }
    const cachedPdfs = allModuleSectionFiles.filter(
      (file) =>
        Boolean(cachedFileIds[file.id]) && isPdfFile(file) && !scannedPdfIdsRef.current.has(file.id),
    );
    if (cachedPdfs.length === 0) {
      return;
    }
    for (const file of cachedPdfs) {
      scannedPdfIdsRef.current.add(file.id);
    }
    let cancelled = false;
    void (async () => {
      const updates: Record<number, number | null> = {};
      await Promise.all(
        cachedPdfs.map(async (file) => {
          const count = await getCachedPdfPageCount(file);
          updates[file.id] = count;
        }),
      );
      if (cancelled) {
        for (const file of cachedPdfs) {
          scannedPdfIdsRef.current.delete(file.id);
        }
        return;
      }
      if (Object.keys(updates).length > 0) {
        setFilePageCounts((prev) => {
          let changed = false;
          for (const [key, value] of Object.entries(updates)) {
            const id = Number(key);
            if (!(id in prev) || prev[id] !== value) {
              changed = true;
              break;
            }
          }
          return changed ? { ...prev, ...updates } : prev;
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [allModuleSectionFiles, cachedFileIds, effectiveSelectionMode]);

  const peopleFallbackUrl = peopleTab?.full_url ?? `${MODULO7_ORIGIN}/courses/${courseId}/users`;
  const conferencesFallbackUrl =
    conferencesTab?.full_url ?? `${MODULO7_ORIGIN}/courses/${courseId}/conferences`;

  const handleRefresh = useCallback(async () => {
    if (!token || !Number.isFinite(courseId) || courseId <= 0) {
      return;
    }
    if (!getNavigatorOnline()) {
      toast.info("Sin conexión. Mostrando datos guardados.");
      return;
    }
    await revalidateCourseDetail(token, courseId);
  }, [courseId, token]);

  const tabListRef = useRef<HTMLDivElement | null>(null);
  const visibleSectionIds = visibleSections.map((section) => section.id);
  const isAnyModalOpen =
    isNotebookModalOpen ||
    isShareFilesModalOpen ||
    isAbsencesModalOpen ||
    isColorPickerOpen;

  const handleSwipeNavigateSection = useCallback(
    (nextSection: CourseSection) => {
      void navigate(getCourseSectionPath(courseId, nextSection));
    },
    [courseId, navigate],
  );

  const {
    dragOffsetX,
    isDragging: isSwipingSection,
    enterDirection: sectionEnterDirection,
  } = useCourseSectionSwipe({
    sections: visibleSectionIds,
    currentSection,
    onNavigateSection: handleSwipeNavigateSection,
    disabled: isAnyModalOpen || effectiveSelectionMode,
  });

  const sectionContentMotionStyle: CSSProperties | undefined =
    isSwipingSection || dragOffsetX !== 0
      ? {
          transform: `translate3d(${dragOffsetX}px, 0, 0)`,
          transition: isSwipingSection
            ? "none"
            : "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)",
        }
      : undefined;

  const sectionEnterClassName =
    sectionEnterDirection === "from-right"
      ? "course-section-enter-from-right"
      : sectionEnterDirection === "from-left"
        ? "course-section-enter-from-left"
        : "";

  useEffect(() => {
    const container = tabListRef.current;
    if (!container) {
      return;
    }
    const activeTab = container.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!activeTab || typeof activeTab.scrollIntoView !== "function") {
      return;
    }
    activeTab.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [currentSection, visibleSections.length]);

  const courseHeaderGradient = buildCourseHeaderGradient(currentCourseColor);
  const isLightColor = isLightCourseColor(currentCourseColor);
  const courseShellStyle = {
    "--course-color": currentCourseColor,
  } as CSSProperties;
  const alignedContainerClass =
    "mx-auto max-w-md md:max-w-2xl lg:max-w-4xl px-4 lg:mx-0 lg:max-w-none lg:px-10 xl:max-w-none xl:px-12";

  return (
    <PageLayout
      title={courseQuery.data?.name ?? "Materia"}
      isSubmodule
      backTo="/"
      forceBackTo
      contentWidth="medium"
      accentColor={currentCourseColor}
      actions={headerActions}
      searchCourseId={Number.isInteger(courseId) && courseId > 0 ? courseId : null}
      bleed
    >
      <PullToRefresh onRefresh={handleRefresh}>
      <section
        data-testid="course-detail-shell"
        data-course-color={currentCourseColor}
        data-course-light={isLightColor ? "true" : undefined}
        style={courseShellStyle}
        className="course-folder-shell"
      >
        <div
          data-testid="course-folder-banner"
          style={{ background: courseHeaderGradient }}
          className="pt-1.5"
        >
          <div className={alignedContainerClass}>
            <div
              ref={tabListRef}
              className="course-folder-tablist flex flex-nowrap items-end overflow-x-auto scroll-px-4 pr-4"
              role="tablist"
              aria-label="Secciones del curso"
            >
              {visibleSections.map((tab) => {
                const isSelected = currentSection === tab.id;
                return (
                  <Link
                    key={tab.id}
                    to={getCourseSectionPath(courseId, tab.id)}
                    role="tab"
                    aria-selected={isSelected}
                    className="course-folder-tab focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      {isSelected ? renderSectionTabIcon(tab.id) : null}
                      <span>{tab.label}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div
            data-testid="course-section-panel"
            className="-mt-px min-h-[calc(100dvh-13rem)] overflow-x-clip rounded-t-[20px] bg-[var(--surface-bg)] lg:min-h-[calc(100dvh-8rem)]"
          >
            <div className={`${alignedContainerClass} pt-3.5 pb-6 lg:pt-5 lg:pb-8`}>
              {isNotebookModalOpen ? (
                <NotebookExportModal
                  courseId={courseId}
                  courseName={courseQuery.data?.name ?? `Curso ${courseId}`}
                  groups={notebookModalGroups}
                  expandedModuleIds={expandedModuleIds}
                  onToggleModule={toggleModule}
                  isSubmitting={isExportingNotebook}
                  initialSelectedFileIds={notebookInitialSelectedIds}
                  onClose={() => {
                    setIsNotebookModalOpen(false);
                    setNotebookInitialSelectedIds(undefined);
                  }}
                  onConfirm={(selectedFiles, notebookName) => {
                    void handleConfirmExportToNotebook(selectedFiles, notebookName);
                  }}
                />
              ) : null}

              {effectiveSelectionMode && isShareFilesModalOpen ? (
                <ShareModuleFilesModal
                  token={token}
                  courseId={courseId}
                  courseName={courseQuery.data?.name ?? `Curso ${courseId}`}
                  selectedFiles={selectedFilesList}
                  totals={selectionTotals}
                  onClose={() => {
                    setIsShareFilesModalOpen(false);
                  }}
                  onShared={() => {
                    handleClearSelection();
                  }}
                />
              ) : null}

              <div
                style={sectionContentMotionStyle}
                className={`space-y-4 ${sectionEnterClassName}`}
              >

              {notebookExportResult ? (
                <Card className="flex flex-wrap items-center justify-between gap-2 border-[var(--brand-primary)]/40 bg-[var(--brand-primary-soft)]/30">
                  <p className="text-xs font-medium text-[var(--text-primary)]">
                    {notebookExportResult.mode === "drive-fallback"
                      ? `Cuenta empresarial: ${notebookExportResult.fileCount} fuente${notebookExportResult.fileCount === 1 ? "" : "s"} subida${notebookExportResult.fileCount === 1 ? "" : "s"} a Google Drive ("${notebookExportResult.notebookName}").`
                      : `Cuaderno "${notebookExportResult.notebookName}" creado con ${notebookExportResult.fileCount} fuente${notebookExportResult.fileCount === 1 ? "" : "s"}.`}
                  </p>
                  <a
                    href={notebookExportResult.notebookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-[var(--brand-primary)] underline"
                  >
                    Abrir cuaderno
                  </a>
                </Card>
              ) : null}

              {currentSection === "home" ? (
                frontPageQuery.isPending ? (
                  <LoadingState label="Cargando página principal..." />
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
                  <LoadingState label="Cargando módulos..." />
                ) : sortedModules.length === 0 ? (
                  <EmptyState title="Este curso aún no tiene módulos publicados" />
                ) : (
                  <div className="space-y-4">
                    {effectiveSelectionMode ? (
                      <ModuleSelectionBar
                        totals={selectionTotals}
                        isNotebookBusy={isPreparingNotebookModal || isExportingNotebook}
                        onClear={handleClearSelection}
                        onShareToChat={() => {
                          setIsShareFilesModalOpen(true);
                        }}
                        onExportToNotebook={() => {
                          const ids = selectedFilesList.map((file) => file.id);
                          void handleOpenNotebookModal(ids);
                        }}
                      />
                    ) : allModuleSectionFiles.length > 0 ? (
                      <div className="flex justify-end">
                        <Button
                          variant="secondary"
                          icon={<CheckSquare weight="bold" className="h-4 w-4" />}
                          onClick={() => {
                            setIsSelectionMode(true);
                          }}
                        >
                          Seleccionar
                        </Button>
                      </div>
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
                        isSelectionMode={effectiveSelectionMode}
                        selectedFileIds={selectedFileIds}
                        filePageCounts={filePageCounts}
                        onEnterSelectionMode={handleEnterSelectionMode}
                        onToggleFileSelection={handleToggleFileSelection}
                      />
                    ))}

                    {!filesForbidden && unlinkedFiles.length > 0 ? (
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
                              <SelectableModuleFileRow
                                key={file.id}
                                fileId={file.id}
                                title={formatFileTitleWithExtension(file.display_name, file)}
                                href={`/courses/${courseId}/files/${file.id}`}
                                file={file}
                                showDownload={needsManualDownload}
                                isDownloading={isDownloading}
                                onDownload={() => {
                                  void handleManualDownload(file);
                                }}
                                isSelectionMode={effectiveSelectionMode}
                                isSelected={Boolean(selectedFileIds[file.id])}
                                pageCount={filePageCounts[file.id]}
                                onEnterSelectionMode={handleEnterSelectionMode}
                                onToggleFileSelection={handleToggleFileSelection}
                              />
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
                  <LoadingState label="Cargando anuncios..." />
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
                  <LoadingState label="Cargando personas..." />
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
                  <div className="space-y-2.5 md:grid md:grid-cols-2 md:gap-2.5 md:space-y-0">
                    {peopleQuery.data?.map((person) => (
                      <PersonCard key={person.id} person={person} href={`/people/${person.id}`} />
                    ))}
                  </div>
                )
              ) : null}

              {currentSection === "conferences" ? (
                conferencesQuery.isPending ? (
                  <LoadingState label="Cargando conferencias..." />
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
                  <div className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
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

              {currentSection === "deliverables" ? (
                assignmentsQuery.isPending ? (
                  <LoadingState label="Cargando pendientes..." />
                ) : (
                  <div className="space-y-3">
                    {activeDeliverables.map((assignment) => (
                      <Link
                        key={assignment.id}
                        to={`/courses/${courseId}/assignments/${assignment.id}`}
                        state={{ backTo: getCourseSectionPath(courseId, "deliverables") }}
                        className="block rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-4 shadow-xs transition hover:border-[var(--brand-secondary)]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 flex-1 items-start gap-2.5">
                            <ModuleItemIcon
                              type={assignment.is_quiz_assignment ? "Quiz" : "Assignment"}
                              title={assignment.name}
                            />
                            <div className="min-w-0 flex-1">
                              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                {assignment.name}
                              </h3>
                              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                {formatDeliverableDueDate(assignment.due_at, nowMs)}
                                {typeof assignment.points_possible === "number" &&
                                assignment.points_possible > 0
                                  ? ` · ${assignment.points_possible} pts`
                                  : ""}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                            {getDeliverableStatusLabel(assignment)}
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                )
              ) : null}

              </div>

              {isAbsencesModalOpen ? (
                <CourseAbsencesModal
                  courseId={courseId}
                  courseName={courseQuery.data?.name ?? `Curso ${courseId}`}
                  course={courseQuery.data}
                  onClose={() => {
                    setIsAbsencesModalOpen(false);
                  }}
                />
              ) : null}

              {isColorPickerOpen ? (
                <PaletteColorPickerModal
                  isOpen
                  label={
                    courseQuery.data?.name
                      ? `Color de ${courseQuery.data.name}`
                      : "Color de materia"
                  }
                  initialColor={currentCourseColor}
                  defaultColor={currentCourseColor}
                  onCancel={() => {
                    setIsColorPickerOpen(false);
                  }}
                  onSave={(hexColor) => {
                    setIsColorPickerOpen(false);
                    updateCourseColorMutation.mutate({ courseId, hexColor });
                  }}
                />
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </PullToRefresh>
    </PageLayout>
  );
}
