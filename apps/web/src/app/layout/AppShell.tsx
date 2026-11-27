import { MagnifyingGlass } from "@phosphor-icons/react";
import { createContext, useContext, useEffect, useState } from "react";
import { matchPath, NavLink, Outlet, useLocation } from "react-router";
import { Modulo7Logo } from "../../components/Modulo7Logo.tsx";
import { formatLastSyncedLabel, useIsOnline, useLastSyncedAt } from "../../lib/pwa/connectivity.ts";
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
  if (matchPath("/courses/:courseId", pathname)) return "Materia";
  return "Módulo 7";
}

export function AppShell() {
  const { pathname } = useLocation();
  const isOnline = useIsOnline();
  const lastSyncedAt = useLastSyncedAt();
  const lastSyncedLabel = formatLastSyncedLabel(lastSyncedAt);
  const [override, setOverride] = useState<{ pathname: string; title: string } | null>(null);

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

          <div
            aria-live="polite"
            className="mx-auto flex max-w-md items-center justify-between gap-2 border-t border-[var(--surface-border)]/70 px-4 py-1.5 text-[11px] text-[var(--text-secondary)]"
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  isOnline ? "bg-emerald-500" : "bg-[var(--danger)]"
                }`}
              />
              <span>{isOnline ? "En línea" : "Sin conexión"}</span>
            </span>
            {lastSyncedLabel ? (
              <span className="truncate">Última sincronización: {lastSyncedLabel}</span>
            ) : null}
          </div>
        </header>

        <main className="mx-auto max-w-md px-4 py-4">
          <Outlet />
        </main>

        <BottomNav />
      </div>
    </HeaderTitleContext>
  );
}
