import { BookOpen, CalendarBlank, ChatCircleDots, GearSix, type Icon } from "@phosphor-icons/react";
import { matchPath, NavLink, useLocation } from "react-router";
import { Modulo7Logo } from "../../component/Modulo7Logo.tsx";

interface NavItem {
  to: string;
  label: string;
  end: boolean;
  icon: Icon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "Materias", end: true, icon: BookOpen },
  { to: "/calendar", label: "Calendario", end: false, icon: CalendarBlank },
  { to: "/chat", label: "Chat", end: false, icon: ChatCircleDots },
  { to: "/settings", label: "Ajustes", end: false, icon: GearSix },
];

const NOTCH_FILL_PATH =
  "M 0 12 L 1444 12 C 1464 12, 1465 56, 1500 56 C 1535 56, 1536 12, 1556 12 L 3000 12 L 3000 160 L 0 160 Z";
const NOTCH_STROKE_PATH =
  "M 0 12 L 1444 12 C 1464 12, 1465 56, 1500 56 C 1535 56, 1536 12, 1556 12 L 3000 12";
const FLAT_FILL_PATH = "M 0 12 L 3000 12 L 3000 160 L 0 160 Z";
const FLAT_STROKE_PATH = "M 0 12 L 3000 12";

/**
 * Navegación principal responsive:
 * - Móvil/tablet (< lg): barra inferior curva fija con botón circular flotante para la pestaña activa.
 * - Escritorio (≥ lg): barra lateral fija a la izquierda con logo y etiquetas.
 * Se renderiza un único árbol DOM para no duplicar enlaces.
 */
export function BottomNav({ hasUnreadChat = false }: { hasUnreadChat?: boolean }) {
  const { pathname } = useLocation();
  const activeIndex = NAV_ITEMS.findIndex((item) =>
    Boolean(matchPath({ path: item.to, end: item.end }, pathname)),
  );
  const hasActiveTab = activeIndex !== -1;
  const notchLeftPercent = hasActiveTab ? ((activeIndex + 0.5) / NAV_ITEMS.length) * 100 : 50;

  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-20 pb-[env(safe-area-inset-bottom)] lg:inset-x-auto lg:top-0 lg:left-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[var(--surface-border)] lg:bg-[var(--surface-card)]/95 lg:pb-0 lg:backdrop-blur-sm xl:w-72"
    >
      {/* Fondo curvo con muesca animada solo en móvil/tablet */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-3 bottom-0 overflow-hidden lg:hidden"
      >
        <div className="relative mx-auto h-full max-w-2xl">
          <svg
            width="3000"
            height="160"
            viewBox="0 0 3000 160"
            fill="none"
            className="absolute top-0 -ml-[1500px] max-w-none drop-shadow-[0_-4px_12px_rgba(0,0,0,0.08)] transition-[left] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] dark:drop-shadow-[0_-4px_14px_rgba(0,0,0,0.32)]"
            style={{ left: `${notchLeftPercent}%` }}
          >
            <path
              d={hasActiveTab ? NOTCH_FILL_PATH : FLAT_FILL_PATH}
              fill="var(--surface-card)"
            />
            <path
              d={hasActiveTab ? NOTCH_STROKE_PATH : FLAT_STROKE_PATH}
              stroke="var(--surface-border)"
              strokeWidth="1"
            />
          </svg>
        </div>
      </div>

      <div aria-hidden="true" className="hidden items-center gap-2.5 px-6 pt-6 pb-8 lg:flex">
        <Modulo7Logo className="h-8 w-8 shrink-0 text-[var(--text-primary)]" />
        <span className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
          Módulo 7.5
        </span>
      </div>

      <div className="relative z-10 mx-auto grid h-16 max-w-2xl grid-cols-4 lg:mx-0 lg:flex lg:h-auto lg:max-w-none lg:flex-col lg:gap-1 lg:px-3">
        {NAV_ITEMS.map(({ to, label, end, icon: IconComponent }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={label}
            className={({ isActive }) =>
              `group relative flex h-full items-center justify-center text-[10px] leading-tight font-medium transition lg:h-auto lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:py-2.5 lg:text-sm ${
                isActive
                  ? "font-semibold text-[var(--brand-secondary)] lg:bg-[var(--brand-secondary-soft)]"
                  : "text-[var(--text-primary)]/70 hover:text-[var(--text-primary)] lg:text-[var(--text-secondary)] lg:opacity-80 lg:hover:bg-[var(--surface-elevated)] lg:hover:opacity-100"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={`relative inline-flex items-center justify-center rounded-full transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] lg:h-auto lg:w-auto lg:translate-y-0 lg:rounded-none lg:bg-none lg:text-current lg:shadow-none ${
                    isActive
                      ? "h-[52px] w-[52px] -translate-y-[22px] text-[var(--brand-primary-fg)] shadow-[0_6px_16px_-2px_color-mix(in_srgb,var(--brand-primary)_48%,transparent)] [background:linear-gradient(145deg,color-mix(in_srgb,var(--brand-primary)_72%,var(--brand-secondary))_0%,var(--brand-primary)_55%,color-mix(in_srgb,var(--brand-primary)_82%,#000000)_100%)] lg:[background:none]"
                      : "h-10 w-10 translate-y-0 group-active:scale-90"
                  }`}
                >
                  <IconComponent
                    weight={isActive ? "fill" : "regular"}
                    aria-hidden="true"
                    className={`transition-transform duration-300 ${
                      isActive ? "h-6 w-6 scale-105 lg:h-5 lg:w-5 lg:scale-100" : "h-6 w-6 lg:h-5 lg:w-5"
                    }`}
                  />
                  {to === "/chat" && hasUnreadChat ? (
                    <span
                      data-testid="chat-unread-indicator"
                      aria-label="Mensajes sin leer"
                      className={`absolute h-2 w-2 rounded-full ${
                        isActive
                          ? "top-2.5 right-2.5 bg-[var(--brand-primary-fg)] lg:-top-0.5 lg:-right-0.5 lg:bg-[var(--brand-primary)]"
                          : "top-1.5 right-1.5 bg-[var(--brand-primary)] lg:-top-0.5 lg:-right-0.5"
                      }`}
                    />
                  ) : null}
                </span>
                <span className="sr-only lg:not-sr-only">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
