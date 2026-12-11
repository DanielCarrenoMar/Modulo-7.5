import type { CustomCalendarEvent } from "@modulo7/shared";
import { ArrowLeft, Bell, MagnifyingGlass } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { matchPath, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Modulo7Logo } from "../../components/Modulo7Logo.tsx";
import { appUpdatesQueryOptions } from "../../lib/appUpdates/appUpdatesApi.ts";
import {
  formatLastSyncedLabel,
  useActiveDownload,
  useIsCellularConnection,
  useIsOnline,
  useLastSyncedAt,
} from "../../lib/pwa/connectivity.ts";
import { RenewTokenModal } from "../../features/auth/component/RenewTokenModal.tsx";
import { CalendarUndoProvider } from "../../features/calendar/CalendarUndoContext.tsx";
import { getNotificationPermissionState, showLocalNotification } from "../../lib/push/pushApi.ts";
import {
  setStoredPat,
  useLastSeenActivityAt,
  useOfflineSyncEnabled,
  useOfflineSyncOnCellular,
  usePat,
  usePatExpired,
  usePushPreferences,
} from "../../lib/storage/preferences.ts";
import { createCanvasClient } from "../../lib/canvas/client.ts";
import { cancelInFlightRevalidations } from "../../lib/canvas/queries.ts";
import {
  getAllStoredAssignmentDiffs,
  getStoredAssignmentsForCourses,
  getStoredFavoriteCourses,
} from "../../lib/storage/db.ts";
import {
  syncAllFavoriteCoursesToDrive,
  useGoogleDriveDuplicationEnabled,
  useGoogleDriveSession,
} from "../../lib/googleDrive/driveClient.ts";
import { syncCalendarEventsWithWorker } from "../../lib/sync/calendarSync.ts";
import { syncFavoriteCoursesOffline } from "../../lib/sync/offlineSync.ts";
import {
  cancelInFlightAutoOfflineSync,
  cancelInFlightOfflineSync,
} from "../../lib/sync/syncState.ts";
import { BottomNav } from "./BottomNav.tsx";

interface HeaderTitleContextValue {
  setTitleOverride: (title: string | null, desktopPrefix?: string) => void;
}

const HeaderTitleContext = createContext<HeaderTitleContextValue | null>(null);

export function useHeaderTitle(title: string | undefined, desktopPrefix?: string) {
  const context = useContext(HeaderTitleContext);

  useEffect(() => {
    if (!context) {
      return;
    }
    context.setTitleOverride(title ?? null, desktopPrefix);
    return () => {
      context.setTitleOverride(null);
    };
  }, [context, title, desktopPrefix]);
}

const ROOT_TAB_PATHS = new Set(["/", "/calendar", "/chat", "/activity", "/settings"]);

function getDefaultPageTitle(pathname: string): string {
  if (pathname === "/") return "Mis materias";
  if (pathname === "/courses/all") return "Todas las materias";
  if (pathname === "/calendar") return "Calendario de entregas";
  if (pathname === "/chat") return "Chat";
  if (matchPath("/chat/:conversationId", pathname)) return "Conversación";
  if (pathname === "/activity") return "Novedades";
  if (pathname === "/settings") return "Ajustes";
  if (pathname === "/settings/appearance") return "Apariencia";
  if (pathname === "/settings/storage") return "Almacenamiento local";
  if (pathname === "/settings/storage/usage") return "Uso de almacenamiento";
  if (pathname === "/settings/google-drive") return "Servicios de Google";
  if (pathname === "/settings/notifications") return "Notificaciones y calendario";
  if (pathname === "/settings/ai") return "IA";
  if (pathname === "/settings/privacy") return "Sesión y privacidad";
  if (pathname === "/settings/privacy-policy" || pathname === "/privacy") {
    return "Política de Privacidad";
  }
  if (pathname === "/settings/terms" || pathname === "/terms") {
    return "Condiciones de Servicio";
  }
  if (pathname === "/search") return "Buscar";
  if (matchPath("/courses/:courseId/pages/:pageUrl", pathname)) return "Página";
  if (matchPath("/courses/:courseId/assignments/:assignmentId", pathname)) return "Tarea";
  if (matchPath("/courses/:courseId/files/:fileId", pathname)) return "Archivo";
  if (matchPath("/courses/:courseId/:section?", pathname)) return "Materia";
  if (matchPath("/calendar/events/:eventUid", pathname)) return "Evento";
  return "Módulo 7.5";
}

function getActiveCourseId(pathname: string): number | null {
  if (pathname === "/courses/all") {
    return null;
  }
  const match =
    matchPath("/courses/:courseId/pages/:pageUrl", pathname) ??
    matchPath("/courses/:courseId/assignments/:assignmentId", pathname) ??
    matchPath("/courses/:courseId/files/:fileId", pathname) ??
    matchPath("/courses/:courseId/:section?", pathname);
  const rawCourseId = match?.params.courseId;
  if (!rawCourseId) {
    return null;
  }
  const parsed = Number(rawCourseId);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function getParentBackPath(pathname: string): string | null {
  if (pathname === "/settings/storage/usage") return "/settings/storage";
  if (pathname.startsWith("/settings/")) return "/settings";
  if (pathname === "/privacy" || pathname === "/terms") {
    return "/settings";
  }
  if (pathname === "/courses/all") return "/";

  const fileMatch = matchPath("/courses/:courseId/files/:fileId", pathname);
  if (fileMatch?.params.courseId) return `/courses/${fileMatch.params.courseId}/modules`;

  const pageMatch = matchPath("/courses/:courseId/pages/:pageUrl", pathname);
  if (pageMatch?.params.courseId) return `/courses/${pageMatch.params.courseId}`;

  const assignmentMatch = matchPath("/courses/:courseId/assignments/:assignmentId", pathname);
  if (assignmentMatch?.params.courseId) return `/courses/${assignmentMatch.params.courseId}`;

  if (matchPath("/courses/:courseId/:section?", pathname)) return "/";
  if (matchPath("/calendar/events/:eventUid", pathname)) return "/calendar";
  if (matchPath("/chat/:conversationId", pathname)) return "/chat";
  return null;
}

/**
 * Ancho máximo de la columna de contenido según la ruta.
 * En móvil se mantiene la columna estrecha; en tablet/PC se amplía según
 * el tipo de contenido (listas/cuadrículas más anchas, formularios y lectura más estrechos).
 */
function getContentWidthClass(pathname: string): string {
  if (pathname.startsWith("/settings")) {
    return "max-w-md md:max-w-2xl lg:max-w-3xl";
  }
  if (
    matchPath("/courses/:courseId/pages/:pageUrl", pathname) ||
    matchPath("/courses/:courseId/assignments/:assignmentId", pathname) ||
    matchPath("/calendar/events/:eventUid", pathname) ||
    (pathname !== "/courses/all" && matchPath("/courses/:courseId/:section?", pathname))
  ) {
    return "max-w-md md:max-w-2xl lg:max-w-4xl";
  }
  if (matchPath("/courses/:courseId/files/:fileId", pathname)) {
    return "max-w-md md:max-w-3xl lg:max-w-5xl";
  }
  return "max-w-md md:max-w-3xl lg:max-w-5xl xl:max-w-6xl";
}

export function getSafeBackToPath(state: unknown): string | null {
  if (typeof state !== "object" || state === null) {
    return null;
  }
  const backTo = (state as { backTo?: unknown }).backTo;
  if (typeof backTo !== "string" || !backTo.startsWith("/") || backTo.startsWith("//")) {
    return null;
  }
  return backTo;
}

const DESKTOP_CONTAINER_CLASS = "lg:mx-0 lg:max-w-none lg:px-10 xl:max-w-none xl:px-12";

export function AppShell() {
  const { pathname, search, state, key: locationKey } = useLocation();
  const navigate = useNavigate();
  const lastNonActivityPathRef = useRef<string>("/");

  useEffect(() => {
    if (pathname !== "/activity") {
      lastNonActivityPathRef.current = `${pathname}${search}`;
    }
  }, [pathname, search]);
  const queryClient = useQueryClient();
  const token = usePat();
  const patExpired = usePatExpired();
  const [dismissedForToken, setDismissedForToken] = useState<string | null>(null);
  const renewModalDismissed = patExpired && dismissedForToken === token;
  const isOnline = useIsOnline();
  const isCellular = useIsCellularConnection();
  const offlineSyncEnabled = useOfflineSyncEnabled();
  const offlineSyncOnCellular = useOfflineSyncOnCellular();
  const driveDuplicationEnabled = useGoogleDriveDuplicationEnabled();
  const driveSession = useGoogleDriveSession();
  const canAutoSync = isOnline && offlineSyncEnabled && (!isCellular || offlineSyncOnCellular);
  const activeDownload = useActiveDownload();
  const lastSyncedAt = useLastSyncedAt();
  const lastSyncedLabel = formatLastSyncedLabel(lastSyncedAt);
  const [override, setOverride] = useState<{
    pathname: string;
    title: string;
    desktopPrefix?: string;
  } | null>(null);
  const wasOnlineRef = useRef(isOnline);

  useEffect(() => {
    const wasOnline = wasOnlineRef.current;
    wasOnlineRef.current = isOnline;
    if (!isOnline) {
      cancelInFlightRevalidations();
      cancelInFlightOfflineSync();
      return;
    }
    if (!wasOnline) {
      void queryClient.invalidateQueries({
        refetchType: "active",
        predicate: (query) =>
          !(
            query.queryKey[0] === "file-viewer" &&
            Boolean((query.state.data as { blob?: Blob | null } | null)?.blob)
          ),
      });
    }
    if (!token) {
      return;
    }
    if (import.meta.env.MODE === "test" && wasOnline) {
      return;
    }
    let cancelled = false;
    void syncCalendarEventsWithWorker(token).then(({ deletedEventUids, customEvents }) => {
      if (!cancelled) {
        queryClient.setQueryData<string[]>(["calendar", "deleted-uids"], deletedEventUids);
        queryClient.setQueryData<CustomCalendarEvent[]>(
          ["calendar", "custom-events"],
          customEvents,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, isOnline, queryClient]);

  useEffect(() => {
    if (!canAutoSync) {
      if (isCellular && !offlineSyncOnCellular) {
        cancelInFlightAutoOfflineSync();
      }
      return;
    }
    if (import.meta.env.MODE === "test" || !token) {
      return;
    }
    let cancelled = false;
    void syncFavoriteCoursesOffline(token, { trigger: "auto" }).then(() => {
      if (!cancelled) {
        void queryClient.invalidateQueries({ queryKey: ["offline"] });
        void queryClient.invalidateQueries({ queryKey: ["calendar", "deleted-uids"] });
        void queryClient.invalidateQueries({ queryKey: ["calendar", "custom-events"] });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, canAutoSync, isCellular, offlineSyncOnCellular, queryClient]);

  useEffect(() => {
    if (
      import.meta.env.MODE === "test" ||
      !token ||
      !isOnline ||
      !driveDuplicationEnabled ||
      !driveSession ||
      (isCellular && !offlineSyncOnCellular)
    ) {
      return;
    }
    void syncAllFavoriteCoursesToDrive(token);
  }, [token, isOnline, isCellular, offlineSyncOnCellular, driveDuplicationEnabled, driveSession]);

  const setTitleOverride = useCallback(
    (title: string | null, desktopPrefix?: string) => {
      setOverride((prev) => {
        if (!title) {
          return prev?.pathname === pathname ? null : prev;
        }
        if (
          prev &&
          prev.pathname === pathname &&
          prev.title === title &&
          prev.desktopPrefix === desktopPrefix
        ) {
          return prev;
        }
        return { pathname, title, desktopPrefix };
      });
    },
    [pathname],
  );

  const activeOverride = override && override.pathname === pathname ? override : null;
  const pageTitle = activeOverride ? (
    activeOverride.desktopPrefix ? (
      <>
        <span className="hidden md:inline">{activeOverride.desktopPrefix} ·</span>{" "}
        {activeOverride.title}
      </>
    ) : (
      activeOverride.title
    )
  ) : (
    getDefaultPageTitle(pathname)
  );
  const isRootTab = ROOT_TAB_PATHS.has(pathname);
  const isChatRoute = pathname === "/chat" || Boolean(matchPath("/chat/:conversationId", pathname));
  const isSearchPage = pathname === "/search";
  const activeCourseId = getActiveCourseId(pathname);
  const searchLinkTarget =
    activeCourseId !== null ? `/search?courseId=${activeCourseId}` : "/search";
  const contentWidth = getContentWidthClass(pathname);

  const lastSeenActivityAt = useLastSeenActivityAt();
  const pushPreferences = usePushPreferences();
  const chatConversationsQuery = useQuery({
    queryKey: ["chat", "conversations", token ?? ""],
    enabled: Boolean(token && isOnline && import.meta.env.MODE !== "test"),
    queryFn: () => createCanvasClient(token ?? "").listConversations(),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const hasUnreadChat = (chatConversationsQuery.data ?? []).some(
    (conv) => conv.workflow_state === "unread",
  );
  const seenUnreadMessageKeysRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    const conversations = chatConversationsQuery.data;
    if (!conversations) {
      return;
    }
    const unreadKeys = new Set<string>();
    const newlyArrived: typeof conversations = [];
    for (const conv of conversations) {
      if (conv.workflow_state !== "unread") {
        continue;
      }
      const key = `${conv.id}:${conv.last_message_at ?? ""}`;
      unreadKeys.add(key);
      if (seenUnreadMessageKeysRef.current !== null && !seenUnreadMessageKeysRef.current.has(key)) {
        newlyArrived.push(conv);
      }
    }
    if (seenUnreadMessageKeysRef.current === null) {
      seenUnreadMessageKeysRef.current = unreadKeys;
      return;
    }
    seenUnreadMessageKeysRef.current = unreadKeys;

    if (
      newlyArrived.length === 0 ||
      !pushPreferences.messageNotificationsEnabled ||
      getNotificationPermissionState() !== "granted"
    ) {
      return;
    }
    for (const conv of newlyArrived) {
      if (pathname === `/chat/${conv.id}`) {
        continue;
      }
      const senderName =
        conv.participants?.find((p) => p.name)?.name ?? conv.subject ?? "Nuevo mensaje";
      const rawPreview = conv.last_message ?? "";
      const body = rawPreview.includes("---M7-CALENDAR-START---")
        ? "Te compartió eventos del calendario"
        : rawPreview.trim() || "Tienes un nuevo mensaje en el chat.";
      void showLocalNotification(`Nuevo mensaje de ${senderName}`, {
        body,
        tag: `chat-conversation-${conv.id}`,
      });
    }
  }, [chatConversationsQuery.data, pathname, pushPreferences.messageNotificationsEnabled]);
  const appUpdatesQuery = useQuery({
    ...appUpdatesQueryOptions(),
    enabled: Boolean(token),
  });
  const activityUnreadQuery = useQuery({
    queryKey: ["activity", "unread-check", token ?? ""],
    enabled: Boolean(token),
    queryFn: async () => {
      const storedCourses = await getStoredFavoriteCourses();
      const diffs = await getAllStoredAssignmentDiffs();
      if (storedCourses.length > 0) {
        const storedAssignments = await getStoredAssignmentsForCourses(
          storedCourses.map((course) => course.id),
        );
        if (storedAssignments.length > 0) {
          return { assignments: storedAssignments, diffs };
        }
      }
      const client = createCanvasClient(token ?? "");
      const courses = await client.getFavoriteCourses();
      const assignmentLists = await Promise.all(
        courses.map((course) => client.getCourseAssignments(course.id)),
      );
      return { assignments: assignmentLists.flat(), diffs };
    },
  });
  const lastSeenActivityMs = lastSeenActivityAt ? Date.parse(lastSeenActivityAt) : Number.NaN;
  const hasUnreadActivity = (() => {
    const assignments = activityUnreadQuery.data?.assignments ?? [];
    const diffs = activityUnreadQuery.data?.diffs ?? [];
    const appUpdates = appUpdatesQuery.data ?? [];
    const timestamps: number[] = [];
    for (const update of appUpdates) {
      const ms = Date.parse(update.publishedAt);
      if (!Number.isNaN(ms)) {
        timestamps.push(ms);
      }
    }
    for (const diff of diffs) {
      const ms = Date.parse(diff.updatedAt || diff.detectedAt);
      if (!Number.isNaN(ms)) {
        timestamps.push(ms);
      }
    }
    for (const assignment of assignments) {
      if (
        assignment.submission?.workflow_state === "graded" ||
        assignment.submission?.score != null
      ) {
        const raw = assignment.submission?.graded_at ?? assignment.updated_at;
        const ms = raw ? Date.parse(raw) : Number.NaN;
        if (!Number.isNaN(ms)) {
          timestamps.push(ms);
        }
      }
    }
    if (timestamps.length === 0) {
      return false;
    }
    if (Number.isNaN(lastSeenActivityMs)) {
      return true;
    }
    return timestamps.some((ts) => ts > lastSeenActivityMs);
  })();

  function handleBack() {
    if (locationKey !== "default") {
      void navigate(-1);
      return;
    }
    const backTo = getSafeBackToPath(state);
    if (backTo) {
      void navigate(backTo);
      return;
    }
    const parentPath = getParentBackPath(pathname);
    if (parentPath) {
      void navigate(parentPath);
      return;
    }
    void navigate("/");
  }

  return (
    <HeaderTitleContext value={{ setTitleOverride }}>
      <CalendarUndoProvider>
        <div
          className={`bg-[var(--surface-bg)] text-[var(--text-primary)] lg:pl-64 xl:pl-72 ${
            isChatRoute
              ? "flex h-dvh flex-col overflow-hidden pb-16 lg:pb-0"
              : "min-h-dvh pb-20 lg:pb-0"
          }`}
        >
          <header className="sticky top-0 z-30 bg-[var(--surface-bg)]/90 backdrop-blur-md">
            <div
              className={`mx-auto flex ${contentWidth} items-center justify-between gap-3 px-4 py-3 lg:py-4 ${DESKTOP_CONTAINER_CLASS}`}
            >
              {isRootTab ? (
                <div className="flex min-w-0 items-center gap-2.5">
                  <Modulo7Logo className="h-7 w-7 shrink-0 text-[var(--text-primary)] lg:hidden" />
                  <h1 className="truncate text-xl font-bold tracking-tight text-[var(--text-primary)] lg:text-2xl">
                    {pageTitle}
                  </h1>
                </div>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <button
                    type="button"
                    aria-label="Volver"
                    onClick={handleBack}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--surface-border)]/80 bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs transition hover:bg-[var(--surface-elevated)] active:scale-95"
                  >
                    <ArrowLeft weight="bold" aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <h1 className="truncate text-lg font-bold tracking-tight text-[var(--text-primary)]">
                    {pageTitle}
                  </h1>
                </div>
              )}

              <div className="flex shrink-0 items-center gap-1">
                {!isSearchPage ? (
                  <NavLink
                    to={searchLinkTarget}
                    aria-label="Buscar"
                    title="Buscar"
                    className={({ isActive }) =>
                      `inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                        isActive
                          ? "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]"
                          : "text-[var(--text-primary)] hover:bg-[var(--surface-card)]"
                      }`
                    }
                  >
                    <MagnifyingGlass weight="bold" aria-hidden="true" className="h-5 w-5" />
                  </NavLink>
                ) : (
                  <span aria-hidden="true" className="h-10 w-10 shrink-0" />
                )}

                <NavLink
                  to="/activity"
                  aria-label="Novedades"
                  title="Novedades"
                  onClick={(event) => {
                    if (pathname === "/activity") {
                      event.preventDefault();
                      void navigate(lastNonActivityPathRef.current || "/");
                    }
                  }}
                  className={({ isActive }) =>
                    `relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                      isActive
                        ? "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--surface-card)]"
                    }`
                  }
                >
                  <Bell weight="bold" aria-hidden="true" className="h-5 w-5" />
                  {hasUnreadActivity ? (
                    <span
                      data-testid="activity-unread-indicator"
                      aria-hidden="true"
                      className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[var(--brand-primary)]"
                    />
                  ) : null}
                </NavLink>
              </div>
            </div>

            {!isOnline ? (
              <div
                aria-live="polite"
                className={`mx-auto flex ${contentWidth} items-center justify-between gap-2 border-t border-[var(--surface-border)]/70 bg-[var(--surface-card)]/90 px-4 py-1.5 text-[11px] text-[var(--text-secondary)] lg:text-xs ${DESKTOP_CONTAINER_CLASS}`}
              >
                <span className="inline-flex shrink-0 items-center gap-1.5 font-medium">
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--danger)]" />
                  <span>Sin conexión</span>
                </span>
                {lastSyncedLabel ? (
                  <span className="truncate text-right">
                    Última sincronización: {lastSyncedLabel}
                  </span>
                ) : null}
              </div>
            ) : activeDownload ? (
              <div
                aria-live="polite"
                className={`mx-auto ${contentWidth} space-y-1 border-t border-[var(--surface-border)]/70 bg-[var(--surface-card)]/90 px-4 py-1.5 text-[11px] text-[var(--text-secondary)] lg:text-xs ${DESKTOP_CONTAINER_CLASS}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 animate-pulse rounded-full bg-emerald-500"
                    />
                    <span>
                      {activeDownload.kind === "drive_upload" ? "Subiendo a Drive" : "Descargando"}
                    </span>
                  </span>
                  <span className="min-w-0 truncate text-right" title={activeDownload.name}>
                    {activeDownload.name}
                  </span>
                </div>
                <progress
                  aria-label={
                    activeDownload.kind === "drive_upload"
                      ? `Subiendo a Drive ${activeDownload.name}`
                      : `Descargando ${activeDownload.name}`
                  }
                  max={100}
                  value={activeDownload.percent ?? undefined}
                  className="block h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)] [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-[var(--brand-primary)] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-[var(--surface-elevated)] [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-[var(--brand-primary)] [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-150"
                />
              </div>
            ) : null}

            {patExpired ? (
              <output
                aria-live="polite"
                className={`mx-auto flex ${contentWidth} items-center justify-between gap-2 border-t border-[var(--danger-border)]/70 bg-[var(--danger-soft)] px-4 py-1.5 text-[11px] text-[var(--danger)] lg:text-xs ${DESKTOP_CONTAINER_CLASS}`}
              >
                <span className="font-medium">Tu token de Módulo 7 venció</span>
                <button
                  type="button"
                  onClick={() => setDismissedForToken(null)}
                  className="shrink-0 font-semibold underline"
                >
                  Renovar
                </button>
              </output>
            ) : null}
          </header>

          <main
            className={
              isChatRoute
                ? "min-h-0 w-full flex-1 overflow-hidden p-0"
                : `mx-auto ${contentWidth} px-4 py-4 lg:py-6 ${DESKTOP_CONTAINER_CLASS}`
            }
          >
            <Outlet />
          </main>

          <BottomNav hasUnreadChat={hasUnreadChat} />

          <RenewTokenModal
            open={patExpired && !renewModalDismissed}
            onDismiss={() => setDismissedForToken(token)}
            onRenewed={() => {
              setDismissedForToken(null);
              void queryClient.invalidateQueries();
            }}
            onLogout={() => {
              setStoredPat(null);
              queryClient.clear();
            }}
          />
        </div>
      </CalendarUndoProvider>
    </HeaderTitleContext>
  );
}
