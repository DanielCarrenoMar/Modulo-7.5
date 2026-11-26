import { Outlet } from "react-router";
import { Modulo7Logo } from "../../components/Modulo7Logo.tsx";
import { BottomNav } from "./BottomNav.tsx";

export function AppShell() {
  return (
    <div className="min-h-dvh bg-[var(--surface-bg)] pb-20 text-[var(--text-primary)]">
      <header className="sticky top-0 z-10 border-b border-[var(--surface-border)] bg-[var(--surface-card)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-md items-center gap-2.5 px-4 py-3">
          <Modulo7Logo className="h-8 w-8" />
          <h1 className="text-base font-bold tracking-tight">modulo 7.5</h1>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 py-4">
        <Outlet />
      </main>

      <BottomNav />
    </div>
  );
}
