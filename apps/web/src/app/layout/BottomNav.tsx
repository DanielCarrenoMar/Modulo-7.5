import {
  BookOpen,
  CalendarBlank,
  ChatCircleDots,
  Clock,
  GearSix,
  type Icon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { matchPath, NavLink, useLocation } from "react-router";
import { Modulo7Logo } from "../../component/Modulo7Logo.tsx";

interface NavItem {
  to: string;
  label: string;
  end: boolean;
  icon: Icon;
  isCenter?: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: "/schedule", label: "Horario", end: false, icon: Clock },
  { to: "/calendar", label: "Calendario", end: false, icon: CalendarBlank },
  { to: "/", label: "Materias", end: true, icon: BookOpen, isCenter: true },
  { to: "/chat", label: "Chat", end: false, icon: ChatCircleDots },
  { to: "/settings", label: "Ajustes", end: false, icon: GearSix },
];

const DESKTOP_ORDER_CLASS: Readonly<Record<string, string>> = {
  "/": "lg:order-1",
  "/schedule": "lg:order-2",
  "/calendar": "lg:order-3",
  "/chat": "lg:order-4",
  "/settings": "lg:order-5",
};

const CENTER_PULSE_DURATION_MS = 450;

// Persiste el estado entre remontajes de PageLayout al navegar entre rutas.
let lastActiveIndex: number | null = null;
let lastCenterPulseAt = 0;

/**
 * Navegación principal responsive:
 * - Móvil/tablet (< lg): barra flotante tipo cápsula con 5 íconos (Horario, Calendario,
 *   Materias como botón central circular destacado con onda al pulsar, Chat y Ajustes)
 *   e indicador inferior neutro deslizante.
 * - Escritorio (≥ lg): barra lateral fija a la izquierda con logo y etiquetas.
 * Se renderiza un único árbol DOM para no duplicar enlaces.
 */
export function BottomNav({
  hasUnreadChat = false,
  unreadChatCount = 0,
  hideOnMobile = false,
}: {
  hasUnreadChat?: boolean;
  unreadChatCount?: number;
  hideOnMobile?: boolean;
}) {
  const { pathname } = useLocation();
  const activeIndex = NAV_ITEMS.findIndex((item) =>
    Boolean(matchPath({ path: item.to, end: item.end }, pathname)),
  );

  // Arranca desde la pestaña previa si existe, para que la barra se deslice al cambiar de ruta.
  const [indicatorIndex, setIndicatorIndex] = useState<number>(() => {
    if (activeIndex < 0) {
      return lastActiveIndex ?? 0;
    }
    if (lastActiveIndex !== null && lastActiveIndex !== activeIndex) {
      return lastActiveIndex;
    }
    return activeIndex;
  });

  // Retoma la animación del botón central si el usuario hizo click justo antes de remontarse.
  const [pulseState, setPulseState] = useState<{ id: number; delayMs: number } | null>(() => {
    const elapsed = Date.now() - lastCenterPulseAt;
    if (lastCenterPulseAt > 0 && elapsed < CENTER_PULSE_DURATION_MS) {
      return { id: lastCenterPulseAt, delayMs: elapsed };
    }
    return null;
  });

  useEffect(() => {
    if (activeIndex < 0) {
      return;
    }
    if (indicatorIndex === activeIndex) {
      lastActiveIndex = activeIndex;
      return;
    }
    let frame1 = 0;
    let frame2 = 0;
    frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => {
        setIndicatorIndex(activeIndex);
        lastActiveIndex = activeIndex;
      });
    });
    return () => {
      window.cancelAnimationFrame(frame1);
      window.cancelAnimationFrame(frame2);
    };
  }, [activeIndex, indicatorIndex]);

  function handleCenterClick() {
    const now = Date.now();
    lastCenterPulseAt = now;
    setPulseState({ id: now, delayMs: 0 });
  }

  return (
    <nav
      aria-label="Navegación principal"
      className={`${
        hideOnMobile ? "hidden " : ""
      }pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:pointer-events-auto lg:inset-x-auto lg:top-0 lg:left-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[var(--surface-border)] lg:bg-[var(--surface-card)]/95 lg:px-0 lg:pb-0 lg:backdrop-blur-sm xl:w-72`}
    >
      <div aria-hidden="true" className="hidden items-center gap-2.5 px-6 pt-6 pb-8 lg:flex">
        <Modulo7Logo className="h-8 w-8 shrink-0 text-[var(--text-primary)]" />
        <span className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
          Módulo 7.5
        </span>
      </div>

      <div className="pointer-events-auto relative mx-auto grid w-full max-w-sm grid-cols-5 items-center rounded-full border border-[var(--surface-border)]/75 bg-[var(--surface-card)]/92 px-2 pt-2 pb-3.5 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.22)] ring-4 ring-[var(--surface-card)]/30 backdrop-blur-xl lg:mx-0 lg:flex lg:w-auto lg:max-w-none lg:flex-col lg:items-stretch lg:gap-1 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:px-3 lg:shadow-none lg:ring-0 lg:backdrop-blur-none">
        {NAV_ITEMS.map(({ to, label, end, icon: IconComponent, isCenter }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={label}
            aria-label={label}
            onClick={isCenter ? handleCenterClick : undefined}
            className={({ isActive }) => {
              const desktopOrder = DESKTOP_ORDER_CLASS[to] ?? "";
              if (isCenter) {
                return `group relative z-10 ${desktopOrder} max-lg:mx-auto max-lg:flex max-lg:h-12 max-lg:w-12 max-lg:items-center max-lg:justify-center max-lg:rounded-full max-lg:bg-[var(--brand-primary)] max-lg:text-[var(--brand-primary-fg)] max-lg:shadow-sm max-lg:transition-transform max-lg:duration-200 max-lg:hover:bg-[var(--brand-primary-hover)] max-lg:active:scale-95 ${
                  isActive
                    ? "lg:bg-[var(--brand-secondary-soft)] lg:font-semibold lg:text-[var(--brand-secondary)]"
                    : "lg:text-[var(--text-secondary)] lg:opacity-80 lg:hover:bg-[var(--surface-elevated)] lg:hover:opacity-100"
                } lg:flex lg:flex-row lg:items-center lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:py-2.5 lg:text-sm lg:font-medium lg:transition-colors lg:duration-200`;
              }
              return `group relative z-10 ${desktopOrder} flex flex-col items-center justify-center gap-0.5 rounded-full py-2 text-[11px] leading-tight font-medium transition-colors duration-200 active:scale-95 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:py-2.5 lg:text-sm lg:active:scale-100 ${
                isActive
                  ? "font-semibold text-[var(--brand-secondary)] lg:bg-[var(--brand-secondary-soft)]"
                  : "text-[var(--text-secondary)]/85 hover:text-[var(--text-primary)] lg:opacity-80 lg:hover:bg-[var(--surface-elevated)] lg:hover:opacity-100"
              }`;
            }}
          >
            {({ isActive }) => (
              <>
                {isCenter && pulseState ? (
                  <span
                    key={pulseState.id}
                    aria-hidden="true"
                    onAnimationEnd={() => setPulseState(null)}
                    style={{ animationDelay: `-${pulseState.delayMs}ms` }}
                    className="bottom-nav-center-pulse pointer-events-none absolute inset-0 rounded-full lg:hidden"
                  />
                ) : null}
                <span className="relative inline-flex shrink-0 items-center justify-center">
                  <IconComponent
                    weight={isActive ? "fill" : "regular"}
                    aria-hidden="true"
                    className="h-6 w-6 shrink-0 transition-transform duration-200 lg:h-5 lg:w-5"
                  />
                  {to === "/chat" && (unreadChatCount > 0 || hasUnreadChat) ? (
                    unreadChatCount > 0 ? (
                      <span
                        data-testid="chat-unread-indicator"
                        aria-label={`${unreadChatCount} mensajes sin leer`}
                        className="absolute -top-1.5 -right-2.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--brand-primary)] px-1 text-[10px] leading-none font-bold text-[var(--brand-primary-fg)] shadow-xs lg:-top-1 lg:-right-1.5 lg:h-4 lg:min-w-4 lg:text-[9px]"
                      >
                        {unreadChatCount > 99 ? "99+" : unreadChatCount}
                      </span>
                    ) : (
                      <span
                        data-testid="chat-unread-indicator"
                        aria-label="Mensajes sin leer"
                        className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[var(--brand-primary)]"
                      />
                    )
                  ) : null}
                </span>
                <span className="sr-only max-w-full truncate lg:not-sr-only">{label}</span>
              </>
            )}
          </NavLink>
        ))}

        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-2 bottom-1.5 transition-opacity duration-200 lg:hidden ${
            activeIndex >= 0 ? "opacity-100" : "opacity-0"
          }`}
        >
          <div
            className="flex w-1/5 justify-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transform: `translateX(${indicatorIndex * 100}%)`,
            }}
          >
            <span className="bottom-nav-indicator-bar h-1 w-9 rounded-full" />
          </div>
        </div>
      </div>
    </nav>
  );
}
