import { Bell, BookOpen, CalendarBlank, GearSix, type Icon } from "@phosphor-icons/react";
import { NavLink } from "react-router";

interface NavItem {
  to: string;
  label: string;
  end: boolean;
  icon: Icon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "Materias", end: true, icon: BookOpen },
  { to: "/calendar", label: "Calendario", end: false, icon: CalendarBlank },
  { to: "/activity", label: "Novedades", end: false, icon: Bell },
  { to: "/settings", label: "Ajustes", end: false, icon: GearSix },
];

export function BottomNav() {
  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 border-t border-[var(--surface-border)] bg-[var(--surface-card)]/95 backdrop-blur-sm"
    >
      <div className="mx-auto grid max-w-md grid-cols-4">
        {NAV_ITEMS.map(({ to, label, end, icon: IconComponent }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 py-2 text-[10px] leading-tight font-medium transition ${
                isActive
                  ? "font-semibold text-[var(--brand-secondary)]"
                  : "text-[var(--text-secondary)] opacity-60 hover:text-[var(--text-primary)] hover:opacity-100"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <IconComponent
                  weight={isActive ? "fill" : "regular"}
                  aria-hidden="true"
                  className="h-6 w-6"
                />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
