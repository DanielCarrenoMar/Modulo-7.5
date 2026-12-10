import { BookOpen, CalendarBlank, ChatCircleDots, GearSix, type Icon } from "@phosphor-icons/react";
import { NavLink } from "react-router";
import { Modulo7Logo } from "../../components/Modulo7Logo.tsx";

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

/**
 * Navegación principal responsive:
 * - Móvil/tablet (< lg): barra inferior fija con 4 pestañas.
 * - Escritorio (≥ lg): barra lateral fija a la izquierda con logo y etiquetas.
 * Se renderiza un único árbol DOM para no duplicar enlaces.
 */
export function BottomNav({ hasUnreadChat = false }: { hasUnreadChat?: boolean }) {
  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--surface-border)] bg-[var(--surface-card)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm lg:inset-x-auto lg:top-0 lg:left-0 lg:flex lg:w-64 lg:flex-col lg:border-t-0 lg:border-r lg:pb-0 xl:w-72"
    >
      <div aria-hidden="true" className="hidden items-center gap-2.5 px-6 pt-6 pb-8 lg:flex">
        <Modulo7Logo className="h-8 w-8 shrink-0 text-[var(--text-primary)]" />
        <span className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
          Módulo 7.5
        </span>
      </div>
      <div className="mx-auto grid max-w-2xl grid-cols-4 lg:mx-0 lg:flex lg:max-w-none lg:flex-col lg:gap-1 lg:px-3">
        {NAV_ITEMS.map(({ to, label, end, icon: IconComponent }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 py-2 text-[10px] leading-tight font-medium transition lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:py-2.5 lg:text-sm ${
                isActive
                  ? "font-semibold text-[var(--brand-secondary)] lg:bg-[var(--brand-secondary-soft)]"
                  : "text-[var(--text-secondary)] opacity-60 hover:text-[var(--text-primary)] hover:opacity-100 lg:opacity-80 lg:hover:bg-[var(--surface-elevated)]"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className="relative inline-flex">
                  <IconComponent
                    weight={isActive ? "fill" : "regular"}
                    aria-hidden="true"
                    className="h-6 w-6 lg:h-5 lg:w-5"
                  />
                  {to === "/chat" && hasUnreadChat ? (
                    <span
                      data-testid="chat-unread-indicator"
                      aria-label="Mensajes sin leer"
                      className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[var(--brand-primary)]"
                    />
                  ) : null}
                </span>
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
