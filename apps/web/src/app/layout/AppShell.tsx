import { createContext, useContext, useEffect, useState } from "react";
import { matchPath, NavLink, Outlet, useLocation } from "react-router";
import { Modulo7Logo } from "../../components/Modulo7Logo.tsx";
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
  if (matchPath("/courses/:courseId/pages/:pageUrl", pathname)) return "Página";
  if (matchPath("/courses/:courseId/assignments/:assignmentId", pathname)) return "Tarea";
  if (matchPath("/courses/:courseId", pathname)) return "Materia";
  return "modulo 7.5";
}

function SettingsGearIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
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
              to="/settings"
              aria-label="Ajustes"
              title="Ajustes"
              className={({ isActive }) =>
                `shrink-0 rounded-xl p-2 transition ${
                  isActive
                    ? "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                }`
              }
            >
              <SettingsGearIcon />
            </NavLink>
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
