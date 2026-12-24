import {
  BookOpen,
  CalendarBlank,
  ChatCircleDots,
  Clock,
  GearSix,
  type Icon,
} from "@phosphor-icons/react";
import { matchPath, NavLink, useLocation } from "react-router";
import { Modulo7Logo } from "../../component/Modulo7Logo.tsx";
import { useVirtualKeyboardOpen } from "../../lib/ui/useVirtualKeyboardOpen.ts";

interface NavItem {
  to: string;
  label: string;
  end: boolean;
  icon: Icon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "Materias", end: true, icon: BookOpen },
  { to: "/calendar", label: "Calendario", end: false, icon: CalendarBlank },
  { to: "/schedule", label: "Horario", end: false, icon: Clock },
  { to: "/chat", label: "Chat", end: false, icon: ChatCircleDots },
];

/**
 * Navegación principal responsive:
 * - Móvil/tablet (< lg): barra flotante translúcida tipo cápsula con 4 pestañas (ícono + etiqueta) e indicador deslizante.
 * - Escritorio (≥ lg): barra lateral fija a la izquierda con logo y etiquetas.
 * Se renderiza un único árbol DOM para no duplicar enlaces.
 */
export function BottomNav({
  hasUnreadChat = false,
  unreadChatCount = 0,
  hideOnMobile = false,
  showSettings = false,
}: {
  hasUnreadChat?: boolean;
  unreadChatCount?: number;
  hideOnMobile?: boolean;
  showSettings?: boolean;
}) {
  const { pathname } = useLocation();
  const isVirtualKeyboardOpen = useVirtualKeyboardOpen();
  const shouldHideOnMobile = hideOnMobile || isVirtualKeyboardOpen;
  const activeIndex = NAV_ITEMS.findIndex((item) =>
    Boolean(matchPath({ path: item.to, end: item.end }, pathname)),
  );
  const hasActiveTab = activeIndex !== -1;

  return (
    <nav
      aria-label="Navegación principal"
      className={`${
        shouldHideOnMobile ? "hidden " : ""
      }pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:pointer-events-auto lg:inset-x-auto lg:top-0 lg:left-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[var(--surface-border)] lg:bg-[var(--surface-card)]/95 lg:px-0 lg:pb-0 lg:backdrop-blur-sm xl:w-72`}
    >
      <div aria-hidden="true" className="hidden items-center gap-2.5 px-6 pt-6 pb-8 lg:flex">
        <Modulo7Logo className="h-8 w-8 shrink-0 text-[var(--text-primary)]" />
        <span className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
          Módulo 7.5
        </span>
      </div>

      <div className="pointer-events-auto relative mx-auto grid w-full max-w-md grid-cols-4 rounded-full border border-[var(--surface-border)]/75 bg-[var(--surface-card)]/85 p-1 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.22)] backdrop-blur-xl lg:mx-0 lg:flex lg:w-auto lg:max-w-none lg:flex-col lg:gap-1 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:px-3 lg:shadow-none lg:backdrop-blur-none">
        {hasActiveTab ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-1 lg:hidden">
            <div
              className="h-full w-1/4 rounded-full bg-[var(--brand-secondary-soft)] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
              style={{ transform: `translateX(${activeIndex * 100}%)` }}
            />
          </div>
        ) : null}

        {NAV_ITEMS.map(({ to, label, end, icon: IconComponent }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={label}
            className={({ isActive }) =>
              `group relative z-10 flex flex-col items-center justify-center gap-0.5 rounded-full py-2 text-[11px] leading-tight font-medium transition-colors duration-200 active:scale-95 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:py-2.5 lg:text-sm lg:active:scale-100 ${
                isActive
                  ? "font-semibold text-[var(--brand-secondary)] lg:bg-[var(--brand-secondary-soft)]"
                  : "text-[var(--text-primary)]/75 hover:text-[var(--text-primary)] lg:text-[var(--text-secondary)] lg:opacity-80 lg:hover:bg-[var(--surface-elevated)] lg:hover:opacity-100"
              }`
            }
          >
            {({ isActive }) => (
              <>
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
                <span className="max-w-full truncate">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>

      {showSettings ? (
        <div className="hidden lg:mt-auto lg:block lg:border-t lg:border-[var(--surface-border)]/75 lg:p-3">
          <NavLink
            to="/settings"
            end={false}
            title="Ajustes"
            className={({ isActive }) =>
              `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-200 ${
                isActive
                  ? "bg-[var(--brand-secondary-soft)] font-semibold text-[var(--brand-secondary)]"
                  : "text-[var(--text-secondary)] opacity-80 hover:bg-[var(--surface-elevated)] hover:opacity-100"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <GearSix
                  weight={isActive ? "fill" : "regular"}
                  aria-hidden="true"
                  className="h-5 w-5 shrink-0 transition-transform duration-200"
                />
                <span className="truncate">Ajustes</span>
              </>
            )}
          </NavLink>
        </div>
      ) : null}
    </nav>
  );
}
