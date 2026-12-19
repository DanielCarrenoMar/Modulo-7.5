import { ArrowLeft, Bell, DotsThreeVertical, MagnifyingGlass } from "@phosphor-icons/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { matchPath, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Modulo7Logo } from "../../component/Modulo7Logo.tsx";
import { useActivityUnreadCheck } from "../../features/activity/activityService.ts";
import {
  formatLastSyncedLabel,
  useActiveDownload,
  useIsCellularConnection,
  useIsOnline,
  useLastSyncedAt,
} from "../../lib/platform/connectivity.ts";
import { RenewTokenModal } from "../../features/auth/component/RenewTokenModal.tsx";
import { CalendarUndoProvider } from "../../features/calendar/CalendarUndoContext.tsx";
import {
  getNotificationPermissionState,
  showLocalNotification,
} from "../../lib/platform/pushApi.ts";
import { setStoredPat, usePat, usePatExpired } from "../../lib/auth/canvasSession.ts";
import {
  useOfflineSyncEnabled,
  useOfflineSyncOnCellular,
  usePushPreferences,
} from "../../lib/ui/preferences/preferencesStore.ts";
import { syncPreferencesWithWorker } from "../../lib/ui/preferences/preferencesService.ts";
import { useLastSeenActivityAt } from "../../lib/domain/activityStore.ts";
import { useGoogleSession } from "../../lib/auth/googleSession.ts";
import { driveRepository } from "../../lib/sync/driveRepository.ts";
import { useGoogleDriveDuplicationEnabled } from "../../lib/sync/driveService.ts";
import { syncCalendarEventsWithWorker } from "../../lib/sync/calendarSync.ts";
import { syncFavoriteCoursesOffline } from "../../lib/sync/offlineSync.ts";
import {
  cancelInFlightAutoOfflineSync,
  cancelInFlightOfflineSync,
} from "../../lib/sync/syncState.ts";
import { useAppUpdates } from "../../lib/platform/appUpdatesService.ts";
import {
  cancelAllRevalidations,
  clearQueryCache,
  invalidateActiveQueriesOnReconnect,
  invalidateAllQueries,
  invalidateOfflineQueries,
} from "../../lib/canvas/cacheService.ts";
import {
  invalidateCalendarSyncQueries,
  setCustomCalendarEventsCache,
  setDeletedCalendarEventUidsCache,
} from "../../lib/sync/calendarSyncService.ts";
import { buildCourseHeaderGradient, isLightCourseColor } from "../../lib/domain/courseVisuals.ts";
import { useChatConversations } from "../../lib/domain/chatSharedService.ts";
import { BottomNav } from "./BottomNav.tsx";

interface HeaderTitleContextValue {
  setTitleOverride: (targetPathname: string, title: string | null, desktopPrefix?: string) => void;
}

const HeaderTitleContext = createContext<HeaderTitleContextValue | null>(null);

export function useHeaderTitle(title: string | undefined, desktopPrefix?: string) {
  const context = useContext(HeaderTitleContext);
  const { pathname } = useLocation();

  useEffect(() => {
    if (!context) {
      return;
    }
    context.setTitleOverride(pathname, title ?? null, desktopPrefix);
  }, [context, pathname, title, desktopPrefix]);

  useEffect(() => {
    return () => {
      context?.setTitleOverride(pathname, null);
    };
  }, [context, pathname]);
}

export interface HeaderMenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
}

interface HeaderActionsContextValue {
  setActionsOverride: (targetPathname: string, actions: readonly HeaderMenuAction[] | null) => void;
}

const HeaderActionsContext = createContext<HeaderActionsContextValue | null>(null);

export function useHeaderActions(actions: readonly HeaderMenuAction[] | undefined) {
  const context = useContext(HeaderActionsContext);
  const { pathname } = useLocation();

  useEffect(() => {
    if (!context) {
      return;
    }
    context.setActionsOverride(pathname, actions && actions.length > 0 ? actions : null);
  }, [context, pathname, actions]);

  useEffect(() => {
    return () => {
      context?.setActionsOverride(pathname, null);
    };
  }, [context, pathname]);
}

interface HeaderAccentColorContextValue {
  setAccentColorOverride: (targetPathname: string, color: string | null) => void;
}

const HeaderAccentColorContext = createContext<HeaderAccentColorContextValue | null>(null);

export function useHeaderAccentColor(color: string | null | undefined) {
  const context = useContext(HeaderAccentColorContext);
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    if (!context) {
      return;
    }
    context.setAccentColorOverride(pathname, color ?? null);
  }, [context, pathname, color]);

  useLayoutEffect(() => {
    return () => {
      context?.setAccentColorOverride(pathname, null);
    };
  }, [context, pathname]);
}

interface HeaderBackToContextValue {
  setBackToOverride: (targetPathname: string, backTo: string | null) => void;
}

const HeaderBackToContext = createContext<HeaderBackToContextValue | null>(null);

export function useHeaderBackTo(backTo: string | null | undefined) {
  const context = useContext(HeaderBackToContext);
  const { pathname } = useLocation();

  useEffect(() => {
    if (!context) {
      return;
    }
    context.setBackToOverride(pathname, backTo ?? null);
  }, [context, pathname, backTo]);

  useEffect(() => {
    return () => {
      context?.setBackToOverride(pathname, null);
    };
  }, [context, pathname]);
}

const ROOT_TAB_PATHS = new Set(["/", "/calendar", "/chat", "/settings"]);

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
  if (pathname === "/settings/wrapped") return "Wrapped";
  if (pathname === "/settings/privacy") return "Sesión y privacidad";
  if (pathname === "/settings/about") return "Acerca de la app";
  if (pathname === "/settings/privacy-policy" || pathname === "/privacy") {
    return "Política de Privacidad";
  }
  if (pathname === "/settings/terms" || pathname === "/terms") {
    return "Condiciones de Servicio";
  }
  if (pathname === "/search") return "Buscar";
  if (matchPath("/people/:personId", pathname)) return "Persona";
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
  if (pathname === "/activity") return "/";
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
  if (matchPath("/people/:personId", pathname)) return "/";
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
    matchPath("/people/:personId", pathname) ||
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
  const token = usePat();
  const patExpired = usePatExpired();
  const [dismissedForToken, setDismissedForToken] = useState<string | null>(null);
  const renewModalDismissed = patExpired && dismissedForToken === token;
  const isOnline = useIsOnline();
  const isCellular = useIsCellularConnection();
  const offlineSyncEnabled = useOfflineSyncEnabled();
  const offlineSyncOnCellular = useOfflineSyncOnCellular();
  const driveDuplicationEnabled = useGoogleDriveDuplicationEnabled();
  const driveSession = useGoogleSession();
  const canAutoSync = isOnline && offlineSyncEnabled && (!isCellular || offlineSyncOnCellular);
  const activeDownload = useActiveDownload();
  const lastSyncedAt = useLastSyncedAt();
  const lastSyncedLabel = formatLastSyncedLabel(lastSyncedAt);
  const [override, setOverride] = useState<{
    pathname: string;
    title: string;
    desktopPrefix?: string;
  } | null>(null);
  const [actionsOverride, setActionsOverrideState] = useState<{
    pathname: string;
    actions: readonly HeaderMenuAction[];
  } | null>(null);
  const [accentColorOverride, setAccentColorOverrideState] = useState<{
    pathname: string;
    color: string;
  } | null>(null);
  const [backToOverride, setBackToOverrideState] = useState<{
    pathname: string;
    backTo: string;
  } | null>(null);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const wasOnlineRef = useRef(isOnline);

  useEffect(() => {
    const wasOnline = wasOnlineRef.current;
    wasOnlineRef.current = isOnline;
    if (!isOnline) {
      cancelAllRevalidations();
      cancelInFlightOfflineSync();
      return;
    }
    if (!wasOnline) {
      void invalidateActiveQueriesOnReconnect();
    }
    if (!token) {
      return;
    }
    if (import.meta.env.MODE === "test" && wasOnline) {
      return;
    }
    let cancelled = false;
    void syncPreferencesWithWorker(token);
    void syncCalendarEventsWithWorker(token).then(({ deletedEventUids, customEvents }) => {
      if (!cancelled) {
        setDeletedCalendarEventUidsCache(deletedEventUids);
        setCustomCalendarEventsCache(customEvents);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, isOnline]);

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
        void invalidateOfflineQueries();
        void invalidateCalendarSyncQueries();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, canAutoSync, isCellular, offlineSyncOnCellular]);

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
    void driveRepository.syncAllFavoriteCourses(token);
  }, [token, isOnline, isCellular, offlineSyncOnCellular, driveDuplicationEnabled, driveSession]);

  const setTitleOverride = useCallback(
    (targetPathname: string, title: string | null, desktopPrefix?: string) => {
      setOverride((prev) => {
        if (!title) {
          return prev?.pathname === targetPathname ? null : prev;
        }
        if (
          prev &&
          prev.pathname === targetPathname &&
          prev.title === title &&
          prev.desktopPrefix === desktopPrefix
        ) {
          return prev;
        }
        return { pathname: targetPathname, title, desktopPrefix };
      });
    },
    [],
  );

  const headerTitleContextValue = useMemo(() => ({ setTitleOverride }), [setTitleOverride]);

  const setActionsOverride = useCallback(
    (targetPathname: string, actions: readonly HeaderMenuAction[] | null) => {
      setActionsOverrideState((prev) => {
        if (!actions || actions.length === 0) {
          return prev?.pathname === targetPathname ? null : prev;
        }
        return { pathname: targetPathname, actions };
      });
    },
    [],
  );

  const headerActionsContextValue = useMemo(() => ({ setActionsOverride }), [setActionsOverride]);

  const setAccentColorOverride = useCallback((targetPathname: string, color: string | null) => {
    setAccentColorOverrideState((prev) => {
      if (!color) {
        return prev?.pathname === targetPathname ? null : prev;
      }
      if (prev && prev.pathname === targetPathname && prev.color === color) {
        return prev;
      }
      return { pathname: targetPathname, color };
    });
  }, []);

  const headerAccentColorContextValue = useMemo(
    () => ({ setAccentColorOverride }),
    [setAccentColorOverride],
  );

  const setBackToOverride = useCallback((targetPathname: string, backTo: string | null) => {
    setBackToOverrideState((prev) => {
      if (!backTo) {
        return prev?.pathname === targetPathname ? null : prev;
      }
      if (prev && prev.pathname === targetPathname && prev.backTo === backTo) {
        return prev;
      }
      return { pathname: targetPathname, backTo };
    });
  }, []);

  const headerBackToContextValue = useMemo(() => ({ setBackToOverride }), [setBackToOverride]);

  useEffect(() => {
    setIsActionsMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isActionsMenuOpen) {
      return;
    }
    function handlePointerDown(event: MouseEvent) {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(event.target as Node)) {
        setIsActionsMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsActionsMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isActionsMenuOpen]);

  const activeOverride = override && override.pathname === pathname ? override : null;
  const pageTitle = activeOverride ? (
    activeOverride.desktopPrefix ? (
      <>
        <span className="hidden md:inline">{activeOverride.desktopPrefix} /</span>{" "}
        {activeOverride.title}
      </>
    ) : (
      activeOverride.title
    )
  ) : (
    getDefaultPageTitle(pathname)
  );
  const isRootTab = ROOT_TAB_PATHS.has(pathname);
  const activeHeaderActions =
    !isRootTab &&
    actionsOverride &&
    actionsOverride.pathname === pathname &&
    actionsOverride.actions.length > 0
      ? actionsOverride.actions
      : null;
  const activeHeaderColor =
    !isRootTab && accentColorOverride && accentColorOverride.pathname === pathname
      ? accentColorOverride.color
      : null;
  const isLightHeaderColor = activeHeaderColor ? isLightCourseColor(activeHeaderColor) : false;
  const headerBackButtonClass = activeHeaderColor
    ? isLightHeaderColor
      ? "border-slate-900/15 bg-white/45 text-slate-900 hover:bg-white/65"
      : "border-white/25 bg-white/15 text-white hover:bg-white/25"
    : "border-[var(--surface-border)]/80 bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]";
  const headerTitleClass = activeHeaderColor
    ? isLightHeaderColor
      ? "text-slate-900"
      : "text-white"
    : "text-[var(--text-primary)]";
  const headerIconIdleClass = activeHeaderColor
    ? isLightHeaderColor
      ? "text-slate-900 hover:bg-slate-900/10"
      : "text-white hover:bg-white/20"
    : "text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]";
  const headerIconActiveClass = activeHeaderColor
    ? isLightHeaderColor
      ? "bg-slate-900/15 text-slate-900"
      : "bg-white/25 text-white"
    : "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]";
  const isChatRoute = pathname === "/chat" || Boolean(matchPath("/chat/:conversationId", pathname));
  const isSearchPage = pathname === "/search";
  const activeCourseId = getActiveCourseId(pathname);
  const searchLinkTarget =
    activeCourseId !== null ? `/search?courseId=${activeCourseId}` : "/search";
  const contentWidth = getContentWidthClass(pathname);

  const lastSeenActivityAt = useLastSeenActivityAt();
  const pushPreferences = usePushPreferences();
  const chatConversationsQuery = useChatConversations(token ?? "", {
    enabled: Boolean(token && isOnline && import.meta.env.MODE !== "test"),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const unreadChatCount = (chatConversationsQuery.data ?? []).filter(
    (conv) => conv.workflow_state === "unread",
  ).length;
  const hasUnreadChat = unreadChatCount > 0;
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
  const appUpdatesQuery = useAppUpdates({
    enabled: Boolean(token),
  });
  const activityUnreadQuery = useActivityUnreadCheck(token ?? "");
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

  const activeBackToOverride =
    backToOverride && backToOverride.pathname === pathname ? backToOverride.backTo : null;

  function handleBack() {
    if (activeBackToOverride) {
      void navigate(activeBackToOverride);
      return;
    }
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
    <HeaderTitleContext value={headerTitleContextValue}>
      <HeaderActionsContext value={headerActionsContextValue}>
        <HeaderAccentColorContext value={headerAccentColorContextValue}>
          <HeaderBackToContext value={headerBackToContextValue}>
            <CalendarUndoProvider>
              <div
                className={`bg-[var(--surface-bg)] text-[var(--text-primary)] lg:pl-64 xl:pl-72 ${
                  isChatRoute
                    ? "flex h-dvh flex-col overflow-hidden pb-20 lg:pb-0"
                    : "min-h-dvh pb-24 lg:pb-0"
                }`}
              >
                <header
                  data-header-accent={activeHeaderColor ?? undefined}
                  style={
                    activeHeaderColor
                      ? { background: buildCourseHeaderGradient(activeHeaderColor) }
                      : undefined
                  }
                  className={
                    activeHeaderColor
                      ? "sticky top-0 z-30"
                      : "sticky top-0 z-30 border-b border-[var(--surface-border)]/75 bg-[var(--surface-card)]/85 backdrop-blur-xl"
                  }
                >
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
                          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border shadow-xs transition active:scale-95 ${headerBackButtonClass}`}
                        >
                          <ArrowLeft weight="bold" aria-hidden="true" className="h-4 w-4" />
                        </button>
                        <h1
                          className={`truncate text-lg font-bold tracking-tight ${headerTitleClass}`}
                        >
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
                              isActive ? headerIconActiveClass : headerIconIdleClass
                            }`
                          }
                        >
                          <MagnifyingGlass weight="bold" aria-hidden="true" className="h-5 w-5" />
                        </NavLink>
                      ) : (
                        <span aria-hidden="true" className="h-10 w-10 shrink-0" />
                      )}

                      {activeHeaderActions ? (
                        <div ref={actionsMenuRef} className="relative">
                          <button
                            type="button"
                            aria-label="Más opciones"
                            title="Más opciones"
                            aria-haspopup="menu"
                            aria-expanded={isActionsMenuOpen}
                            onClick={() => {
                              setIsActionsMenuOpen((open) => !open);
                            }}
                            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                              isActionsMenuOpen ? headerIconActiveClass : headerIconIdleClass
                            }`}
                          >
                            <DotsThreeVertical
                              weight="bold"
                              aria-hidden="true"
                              className="h-5 w-5"
                            />
                          </button>

                          {isActionsMenuOpen ? (
                            <div
                              role="menu"
                              aria-label="Opciones de la página"
                              className="absolute right-0 top-full z-50 mt-1.5 min-w-52 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-1.5 shadow-lg"
                            >
                              {activeHeaderActions.map((action) => (
                                <button
                                  key={action.id}
                                  type="button"
                                  role="menuitem"
                                  disabled={action.disabled}
                                  onClick={() => {
                                    setIsActionsMenuOpen(false);
                                    action.onSelect();
                                  }}
                                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-elevated)] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {action.icon ? (
                                    <span
                                      aria-hidden="true"
                                      className="shrink-0 text-[var(--text-secondary)]"
                                    >
                                      {action.icon}
                                    </span>
                                  ) : null}
                                  <span className="truncate">{action.label}</span>
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : (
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
                                : "text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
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
                      )}
                    </div>
                  </div>

                  {!isOnline ? (
                    <div
                      aria-live="polite"
                      className={`mx-auto flex ${contentWidth} items-center justify-between gap-2 border-t border-[var(--surface-border)]/70 bg-[var(--surface-card)]/90 px-4 py-1.5 text-[11px] text-[var(--text-secondary)] lg:text-xs ${DESKTOP_CONTAINER_CLASS}`}
                    >
                      <span className="inline-flex shrink-0 items-center gap-1.5 font-medium">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-full bg-[var(--danger)]"
                        />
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
                            {activeDownload.kind === "drive_upload"
                              ? "Subiendo a Drive"
                              : "Descargando"}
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
                      : activeHeaderColor
                        ? "w-full p-0"
                        : `mx-auto ${contentWidth} px-4 py-4 lg:py-6 ${DESKTOP_CONTAINER_CLASS}`
                  }
                >
                  <Outlet />
                </main>

                <BottomNav hasUnreadChat={hasUnreadChat} unreadChatCount={unreadChatCount} />

                <RenewTokenModal
                  open={patExpired && !renewModalDismissed}
                  onDismiss={() => setDismissedForToken(token)}
                  onRenewed={() => {
                    setDismissedForToken(null);
                    void invalidateAllQueries();
                  }}
                  onLogout={() => {
                    setStoredPat(null);
                    clearQueryCache();
                  }}
                />
              </div>
            </CalendarUndoProvider>
          </HeaderBackToContext>
        </HeaderAccentColorContext>
      </HeaderActionsContext>
    </HeaderTitleContext>
  );
}
