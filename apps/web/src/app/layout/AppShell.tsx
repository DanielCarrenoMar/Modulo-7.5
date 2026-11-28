import { MagnifyingGlass } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState } from "react";
import { matchPath, NavLink, Outlet, useLocation } from "react-router";
import { Modulo7Logo } from "../../components/Modulo7Logo.tsx";
import {
  formatLastSyncedLabel,
  useActiveDownload,
  useIsCellularConnection,
  useIsOnline,
  useLastSyncedAt,
} from "../../lib/pwa/connectivity.ts";
import {
  useOfflineSyncEnabled,
  useOfflineSyncOnCellular,
  usePat,
} from "../../lib/storage/preferences.ts";
import {
  cancelInFlightAutoOfflineSync,
  syncFavoriteCoursesOffline,
} from "../../lib/sync/offlineSync.ts";
import { BottomNav } from "./BottomNav.tsx";

interface HeaderTitleContextValue {
  setTitleOverride: (title: string | null) => void;
}

const HeaderTitleContext = createContext<HeaderTitleContextValue | null>(null);

export function useHeaderTitle(title: string | undefined) {
  const context = useContext(HeaderTitleContext);

  useEffect(() => {
    if (!context) {
      return;
    }
    context.setTitleOverride(title ?? null);
    return () => {
      context.setTitleOverride(null);
    };
  }, [context, title]);
}

function getDefaultPageTitle(pathname: string): string {
  if (pathname === "/") return "Mis materias";
  if (pathname === "/courses/all") return "Todas las materias";
  if (pathname === "/calendar") return "Calendario de entregas";
  if (pathname === "/activity") return "Novedades";
  if (pathname === "/settings") return "Ajustes";
  if (pathname === "/search") return "Buscar";
  if (matchPath("/courses/:courseId/pages/:pageUrl", pathname)) return "Página";
  if (matchPath("/courses/:courseId/assignments/:assignmentId", pathname)) return "Tarea";
  if (matchPath("/courses/:courseId/files/:fileId", pathname)) return "Archivo";
  if (matchPath("/courses/:courseId/:section?", pathname)) return "Materia";
  return "Módulo 7";
}

export function AppShell() {
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const token = usePat();
  const isOnline = useIsOnline();
  const isCellular = useIsCellularConnection();
  const offlineSyncEnabled = useOfflineSyncEnabled();
  const offlineSyncOnCellular = useOfflineSyncOnCellular();
  const canAutoSync = isOnline && offlineSyncEnabled && (!isCellular || offlineSyncOnCellular);
  const activeDownload = useActiveDownload();
  const lastSyncedAt = useLastSyncedAt();
  const lastSyncedLabel = formatLastSyncedLabel(lastSyncedAt);
  const [override, setOverride] = useState<{ pathname: string; title: string } | null>(null);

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
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, canAutoSync, isCellular, offlineSyncOnCellular, queryClient]);

  const setTitleOverride = (title: string | null) => {
    setOverride(title ? { pathname, title } : null);
  };

  const pageTitle =
    override && override.pathname === pathname ? override.title : getDefaultPageTitle(pathname);

  return (
    <HeaderTitleContext value={{ setTitleOverride }}>
      <div className="min-h-dvh bg-[var(--surface-bg)] pb-20 text-[var(--text-primary)]">
        <header className="sticky top-0 z-10 border-b border-[var(--surface-border)] bg-[var(--surface-card)]/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-md items-center justify-between gap-2.5 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Modulo7Logo className="h-8 w-8 shrink-0" />
              <h1 className="truncate text-base font-bold tracking-tight">{pageTitle}</h1>
            </div>

            <NavLink
              to="/search"
              aria-label="Buscar"
              title="Buscar"
              className={({ isActive }) =>
                `shrink-0 rounded-xl p-2 transition ${
                  isActive
                    ? "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                }`
              }
            >
              <MagnifyingGlass weight="regular" aria-hidden="true" className="h-5 w-5" />
            </NavLink>
          </div>

          {!isOnline ? (
            <div
              aria-live="polite"
              className="mx-auto flex max-w-md items-center justify-between gap-2 border-t border-[var(--surface-border)]/70 px-4 py-1.5 text-[11px] text-[var(--text-secondary)]"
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
              className="mx-auto max-w-md space-y-1 border-t border-[var(--surface-border)]/70 px-4 py-1.5 text-[11px] text-[var(--text-secondary)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 animate-pulse rounded-full bg-emerald-500"
                  />
                  <span>Descargando</span>
                </span>
                <span className="min-w-0 truncate text-right" title={activeDownload.name}>
                  {activeDownload.name}
                </span>
              </div>
              <progress
                aria-label={`Descargando ${activeDownload.name}`}
                max={100}
                value={activeDownload.percent ?? undefined}
                className="block h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)] [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-[var(--brand-primary)] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-[var(--surface-elevated)] [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-[var(--brand-primary)] [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-150"
              />
            </div>
          ) : null}
        </header>

        <main className="mx-auto max-w-md px-4 py-4">
          <Outlet />
        </main>

        <BottomNav />
      </div>
    </HeaderTitleContext>
  );
}
