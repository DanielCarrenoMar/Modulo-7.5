import { NavLink } from "react-router";

const NAV_ITEMS = [
  { to: "/", label: "Materias", end: true },
  { to: "/calendar", label: "Calendario", end: false },
  { to: "/activity", label: "Novedades", end: false },
  { to: "/settings", label: "Ajustes", end: false },
] as const;

export function BottomNav() {
  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 border-t border-[var(--surface-border)] bg-[var(--surface-card)]/95 backdrop-blur-sm"
    >
      <div className="mx-auto grid max-w-md grid-cols-4">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center py-3 text-xs font-medium transition ${
                isActive
                  ? "font-semibold text-[var(--brand-secondary)]"
                  : "text-[var(--text-secondary)]"
              }`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
