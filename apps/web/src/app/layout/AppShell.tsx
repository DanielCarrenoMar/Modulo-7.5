import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Outlet, useLocation } from "react-router";
import { useActivityUnreadCheck } from "../../features/activity/activityService.ts";
import { RenewTokenModal } from "../../features/auth/component/RenewTokenModal.tsx";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarUndoProvider } from "../../features/calendar/CalendarUndoContext.tsx";
import { SCHEDULE_QUERY_KEY, syncScheduleWithWorker } from "../../features/schedule/scheduleSync.ts";
import { usePat, usePatExpired } from "../../lib/auth/canvasSession.ts";
import { useGoogleSession } from "../../lib/auth/googleSession.ts";
import { logoutAndWipeLocalData } from "../../lib/auth/sessionLogout.ts";
import {
  cancelAllRevalidations,
  invalidateActiveQueriesOnReconnect,
  invalidateAllQueries,
  invalidateOfflineQueries,
} from "../../lib/canvas/cacheService.ts";
import { useLastSeenActivityAt } from "../../lib/domain/activityStore.ts";
import { useChatConversations } from "../../lib/domain/chatSharedService.ts";
import { getConversationPreviewText } from "../../lib/domain/chatUtils.ts";
import { useAppUpdates } from "../../lib/platform/appUpdatesService.ts";
import {
  useActiveDownload,
  useIsCellularConnection,
  useIsOnline,
  useLastSyncedAt,
  type ActiveDownloadProgress,
} from "../../lib/platform/connectivity.ts";
import {
  getNotificationPermissionState,
  showLocalNotification,
} from "../../lib/platform/pushApi.ts";
import { syncCalendarEventsWithWorker } from "../../lib/sync/calendarSync.ts";
import {
  invalidateCalendarSyncQueries,
  setCustomCalendarEventsCache,
  setDeletedCalendarEventUidsCache,
} from "../../lib/sync/calendarSyncService.ts";
import { driveRepository } from "../../lib/external/drive/driveRepository.ts";
import { useGoogleDriveDuplicationEnabled } from "../../lib/external/drive/driveService.ts";
import { getGraderSyncConfig } from "../../lib/external/grader/graderService.ts";
import { syncEvaluationsToGrader } from "../../lib/external/grader/graderSyncService.ts";
import { syncFavoriteCoursesOffline } from "../../lib/sync/offlineSync.ts";
import {
  cancelInFlightAutoOfflineSync,
  cancelInFlightOfflineSync,
} from "../../lib/sync/syncState.ts";
import { syncPreferencesWithWorker } from "../../lib/ui/preferences/preferencesService.ts";
import {
  useOfflineSyncEnabled,
  useOfflineSyncOnCellular,
  usePushPreferences,
} from "../../lib/ui/preferences/preferencesStore.ts";

export interface HeaderMenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
}

export interface AppShellContextValue {
  isOnline: boolean;
  activeDownload: ActiveDownloadProgress | null;
  lastSyncedAt: string | null;
  patExpired: boolean;
  onOpenRenewToken: () => void;
  hasUnreadChat: boolean;
  unreadChatCount: number;
  hasUnreadActivity: boolean;
  lastNonActivityPath: string;
}

const AppShellContext = createContext<AppShellContextValue | null>(null);

export function useAppShell(): AppShellContextValue {
  const ctx = useContext(AppShellContext);
  if (!ctx) {
    throw new Error("useAppShell must be used inside AppShell");
  }
  return ctx;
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

export function AppShell() {
  const { pathname, search } = useLocation();
  const [navHistory, setNavHistory] = useState({
    current: pathname,
    lastNonActivity: "/",
  });
  if (navHistory.current !== pathname) {
    setNavHistory({
      current: pathname,
      lastNonActivity:
        pathname !== "/activity" ? `${pathname}${search}` : navHistory.lastNonActivity,
    });
  }
  const lastNonActivityPath = navHistory.lastNonActivity;

  const token = usePat();
  const queryClient = useQueryClient();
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
        if (getGraderSyncConfig().syncEvaluationsEnabled) {
          void syncEvaluationsToGrader().catch(() => {
            // Best-effort background sync with Grader.
          });
        }
      }
    });
    void syncScheduleWithWorker(token).then((snapshot) => {
      if (!cancelled) {
        queryClient.setQueryData(SCHEDULE_QUERY_KEY, snapshot);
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
        : getConversationPreviewText(rawPreview) || "Tienes un nuevo mensaje en el chat.";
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

  const onOpenRenewToken = useCallback(() => {
    setDismissedForToken(null);
  }, []);

  const contextValue = useMemo<AppShellContextValue>(
    () => ({
      isOnline,
      activeDownload,
      lastSyncedAt,
      patExpired,
      onOpenRenewToken,
      hasUnreadChat,
      unreadChatCount,
      hasUnreadActivity,
      lastNonActivityPath,
    }),
    [
      isOnline,
      activeDownload,
      lastSyncedAt,
      patExpired,
      onOpenRenewToken,
      hasUnreadChat,
      unreadChatCount,
      hasUnreadActivity,
      lastNonActivityPath,
    ],
  );

  return (
    <AppShellContext value={contextValue}>
      <CalendarUndoProvider>
        <Outlet />

        <RenewTokenModal
          open={patExpired && !renewModalDismissed}
          onDismiss={() => setDismissedForToken(token)}
          onRenewed={() => {
            setDismissedForToken(null);
            void invalidateAllQueries();
          }}
          onLogout={() => {
            void logoutAndWipeLocalData();
          }}
        />
      </CalendarUndoProvider>
    </AppShellContext>
  );
}
