import { ArrowLeft } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { Modulo7Logo } from "../../component/Modulo7Logo.tsx";

interface LegalPageShellProps {
  standalone?: boolean;
  title: string;
  children: ReactNode;
}

export function LegalPageShell({ standalone = false, title, children }: LegalPageShellProps) {
  if (!standalone) {
    return (
      <PageLayout title={title} isSubmodule backTo="/settings" contentWidth="narrow">
        <div className="space-y-4">{children}</div>
      </PageLayout>
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--surface-bg)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-20 border-b border-[var(--surface-border)] bg-[var(--surface-bg)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Modulo7Logo className="h-8 w-8" />
            <div>
              <h1 className="text-sm font-bold leading-tight text-[var(--text-primary)]">
                {title}
              </h1>
              <p className="text-[11px] text-[var(--text-secondary)]">Módulo 7.5</p>
            </div>
          </div>

          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Volver al inicio</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 px-4 py-6">{children}</main>
    </div>
  );
}
