import {
  ArrowLeft,
  Bell,
  DotsThreeVertical,
  GearSix,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router";
import { Modulo7Logo } from "../../component/Modulo7Logo.tsx";
import { buildCourseHeaderGradient, isLightCourseColor } from "../../lib/domain/courseVisuals.ts";
import { formatLastSyncedLabel } from "../../lib/platform/connectivity.ts";
import { getSafeBackToPath, useAppShell, type HeaderMenuAction } from "./AppShell.tsx";
import { BottomNav } from "./BottomNav.tsx";
import { useIsDesktop } from "./useIsDesktop.ts";

export type PageContentWidth = "default" | "narrow" | "medium" | "wide";

const CONTENT_WIDTH_CLASSES: Record<PageContentWidth, string> = {
  narrow: "max-w-md md:max-w-2xl lg:max-w-3xl",
  medium: "max-w-md md:max-w-2xl lg:max-w-4xl",
  wide: "max-w-md md:max-w-3xl lg:max-w-5xl",
  default: "max-w-md md:max-w-3xl lg:max-w-5xl xl:max-w-6xl",
};

const DESKTOP_CONTAINER_CLASS = "lg:mx-0 lg:max-w-none lg:px-10 xl:max-w-none xl:px-12";

export interface PageLayoutProps {
  /** Título mostrado en el header */
  title: string;
  /** Prefijo opcional mostrado antes del título en pantallas md+ (ej. nombre de materia) */
  desktopPrefix?: string;
  /** Si es un submódulo/página secundaria: muestra botón "Volver" en lugar del logo */
  isSubmodule?: boolean;
  /** Ruta de respaldo al pulsar "Volver" cuando no hay historial ni state.backTo */
  backTo?: string;
  /** Si es true, "Volver" siempre navega a `backTo` ignorando el historial */
  forceBackTo?: boolean;
  /** Oculta el navbar inferior flotante en móvil (mantiene el sidebar en escritorio) */
  hideBottomNav?: boolean;
  /** Contenedor h-dvh flex sin scroll externo ni padding en <main> (ej. Chat) */
  fullHeight?: boolean;
  /** Color de acento opcional para el gradiente del header (ej. color de la materia) */
  accentColor?: string | null;
  /** Acciones opcionales del menú desplegable (⋮) en el header */
  actions?: readonly HeaderMenuAction[];
  /** Ancho máximo de la columna de contenido */
  contentWidth?: PageContentWidth;
  /** ID de materia para prefiltrar el enlace de búsqueda (/search?courseId=...) */
  searchCourseId?: number | null;
  /** Oculta el botón de búsqueda (ej. en SearchPage) */
  hideSearch?: boolean;
  /** Quita el padding del <main> para contenido de ancho completo */
  bleed?: boolean;
  children: ReactNode;
}

export function PageLayout({
  title,
  desktopPrefix,
  isSubmodule = false,
  backTo,
  forceBackTo = false,
  hideBottomNav = false,
  fullHeight = false,
  accentColor,
  actions,
  contentWidth = "default",
  searchCourseId,
  hideSearch = false,
  bleed = false,
  children,
}: PageLayoutProps) {
  const { pathname, state, key: locationKey } = useLocation();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const {
    isOnline,
    activeDownload,
    lastSyncedAt,
    patExpired,
    onOpenRenewToken,
    hasUnreadChat,
    unreadChatCount,
    hasUnreadActivity,
    lastNonActivityPath,
  } = useAppShell();

  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);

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

  const widthClass = CONTENT_WIDTH_CLASSES[contentWidth];
  const lastSyncedLabel = formatLastSyncedLabel(lastSyncedAt);
  const activeHeaderActions = isSubmodule && actions && actions.length > 0 ? actions : null;
  const activeHeaderColor = isSubmodule && accentColor ? accentColor : null;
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
  const headerSubtitleClass = activeHeaderColor
    ? isLightHeaderColor
      ? "text-slate-900/75"
      : "text-white/80"
    : "text-[var(--text-secondary)]";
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

  const headerStatusSubtitle = !isOnline ? (
    <div
      aria-live="polite"
      className={`flex min-w-0 items-center gap-1.5 text-[11px] leading-tight lg:text-xs ${headerSubtitleClass}`}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full bg-[var(--danger)]${
          activeHeaderColor && !isLightHeaderColor ? " ring-1 ring-white/70" : ""
        }`}
      />
      <span className="shrink-0 font-medium">Sin conexión</span>
      {lastSyncedLabel ? (
        <>
          <span aria-hidden="true" className="shrink-0">
            ·
          </span>
          <span className="min-w-0 truncate">
            <span className="hidden sm:inline">Última sincronización: </span>
            {lastSyncedLabel}
          </span>
        </>
      ) : null}
    </div>
  ) : activeDownload ? (
    <div
      aria-live="polite"
      className={`flex min-w-0 items-center gap-1.5 text-[11px] leading-tight lg:text-xs ${headerSubtitleClass}`}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-500"
      />
      <span className="shrink-0 font-medium">
        {activeDownload.kind === "drive_upload" ? "Subiendo a Drive" : "Descargando"}
      </span>
      <span aria-hidden="true" className="shrink-0">
        ·
      </span>
      <span className="min-w-0 truncate" title={activeDownload.name}>
        {activeDownload.name}
      </span>
    </div>
  ) : null;

  const searchLinkTarget =
    searchCourseId !== null && searchCourseId !== undefined
      ? `/search?courseId=${searchCourseId}`
      : "/search";

  function handleBack() {
    if (forceBackTo && backTo) {
      void navigate(backTo);
      return;
    }
    if (locationKey !== "default") {
      void navigate(-1);
      return;
    }
    const safeBackTo = getSafeBackToPath(state);
    if (safeBackTo) {
      void navigate(safeBackTo);
      return;
    }
    if (backTo) {
      void navigate(backTo);
      return;
    }
    void navigate("/");
  }

  return (
    <div
      className={`bg-[var(--surface-bg)] text-[var(--text-primary)] lg:pl-64 xl:pl-72 ${
        fullHeight
          ? `flex h-dvh flex-col overflow-hidden ${hideBottomNav ? "pb-0" : "pb-20"} lg:pb-0`
          : `min-h-dvh ${hideBottomNav ? "pb-0" : "pb-24"} lg:pb-0`
      }`}
    >
      <header
        data-header-accent={activeHeaderColor ?? undefined}
        style={
          activeHeaderColor ? { background: buildCourseHeaderGradient(activeHeaderColor) } : undefined
        }
        className={
          activeHeaderColor
            ? "sticky top-0 z-30"
            : "sticky top-0 z-30 border-b border-[var(--surface-border)]/75 bg-[var(--surface-card)]/85 backdrop-blur-xl"
        }
      >
        <div
          className={`mx-auto flex ${widthClass} items-center justify-between gap-3 px-4 py-3 lg:py-4 ${DESKTOP_CONTAINER_CLASS}`}
        >
          {isSubmodule ? (
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                aria-label="Volver"
                onClick={handleBack}
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border shadow-xs transition active:scale-95 ${headerBackButtonClass}`}
              >
                <ArrowLeft weight="bold" aria-hidden="true" className="h-4 w-4" />
              </button>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <h1
                  className={`truncate text-lg font-bold leading-tight tracking-tight ${headerTitleClass}`}
                >
                  {desktopPrefix ? (
                    <>
                      <span className="hidden md:inline">{desktopPrefix}/</span>
                      {title}
                    </>
                  ) : (
                    title
                  )}
                </h1>
                {headerStatusSubtitle}
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <Modulo7Logo className="h-7 w-7 shrink-0 text-[var(--text-primary)] lg:hidden" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <h1 className="truncate text-xl font-bold leading-tight tracking-tight text-[var(--text-primary)] lg:text-2xl">
                  {title}
                </h1>
                {headerStatusSubtitle}
              </div>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1">
            {!hideSearch ? (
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
                  <DotsThreeVertical weight="bold" aria-hidden="true" className="h-5 w-5" />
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
              <>
                <NavLink
                  to="/activity"
                  aria-label="Novedades"
                  title="Novedades"
                  onClick={(event) => {
                    if (pathname === "/activity") {
                      event.preventDefault();
                      void navigate(lastNonActivityPath || "/");
                    }
                  }}
                  className={({ isActive }) =>
                    `relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                      isActive ? headerIconActiveClass : headerIconIdleClass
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
                {!isDesktop ? (
                  <NavLink
                    to="/settings"
                    aria-label="Ajustes"
                    title="Ajustes"
                    className={({ isActive }) =>
                      `inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                        isActive ? headerIconActiveClass : headerIconIdleClass
                      }`
                    }
                  >
                    <GearSix weight="bold" aria-hidden="true" className="h-5 w-5" />
                  </NavLink>
                ) : null}
              </>
            )}
          </div>
        </div>

        {isOnline && activeDownload ? (
          <progress
            aria-label={
              activeDownload.kind === "drive_upload"
                ? `Subiendo a Drive ${activeDownload.name}`
                : `Descargando ${activeDownload.name}`
            }
            max={100}
            value={activeDownload.percent ?? undefined}
            className="absolute inset-x-0 bottom-0 block h-0.5 w-full overflow-hidden bg-[var(--surface-elevated)] [&::-moz-progress-bar]:bg-[var(--brand-primary)] [&::-webkit-progress-bar]:bg-[var(--surface-elevated)] [&::-webkit-progress-value]:bg-[var(--brand-primary)] [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-150"
          />
        ) : null}

        {patExpired ? (
          <output
            aria-live="polite"
            className={`mx-auto flex ${widthClass} items-center justify-between gap-2 border-t border-[var(--danger-border)]/70 bg-[var(--danger-soft)] px-4 py-1.5 text-[11px] text-[var(--danger)] lg:text-xs ${DESKTOP_CONTAINER_CLASS}`}
          >
            <span className="font-medium">Tu token de Módulo 7 venció</span>
            <button
              type="button"
              onClick={onOpenRenewToken}
              className="shrink-0 font-semibold underline"
            >
              Renovar
            </button>
          </output>
        ) : null}
      </header>

      <main
        className={
          fullHeight
            ? "min-h-0 w-full flex-1 overflow-hidden p-0"
            : bleed || activeHeaderColor
              ? "w-full p-0"
              : `mx-auto ${widthClass} px-4 py-4 lg:py-6 ${DESKTOP_CONTAINER_CLASS}`
        }
      >
        {children}
      </main>

      <BottomNav
        hasUnreadChat={hasUnreadChat}
        unreadChatCount={unreadChatCount}
        hideOnMobile={hideBottomNav}
        showSettings={isDesktop}
      />
    </div>
  );
}
