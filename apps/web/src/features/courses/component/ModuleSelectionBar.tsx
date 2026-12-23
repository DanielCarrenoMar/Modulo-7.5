import { ChatCircleDots, Notebook, X } from "@phosphor-icons/react";
import type { SelectionTotals } from "../moduleSelectionUtils.ts";

interface ModuleSelectionBarProps {
  totals: SelectionTotals;
  isNotebookBusy?: boolean;
  onClear: () => void;
  onShareToChat: () => void;
  onExportToNotebook: () => void;
}

export function ModuleSelectionBar({
  totals,
  isNotebookBusy = false,
  onClear,
  onShareToChat,
  onExportToNotebook,
}: ModuleSelectionBarProps) {
  const countLabel =
    totals.count === 1 ? "1 seleccionado" : `${totals.count} seleccionados`;
  const hasSelection = totals.count > 0;

  return (
    <section
      aria-label="Acciones de selección múltiple"
      data-testid="module-selection-bar"
      className="sticky top-0 z-30 -mx-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--brand-primary)]/40 bg-[var(--surface-card)]/95 px-3 py-2.5 shadow-md backdrop-blur-md"
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onClear}
          aria-label="Cancelar selección"
          title="Cancelar selección"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
        >
          <X weight="bold" aria-hidden="true" className="h-4 w-4" />
        </button>

        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {countLabel}
          </p>
          <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <span data-testid="selection-total-mb">{totals.totalMegabytesLabel}</span>
            <span aria-hidden="true">·</span>
            <span data-testid="selection-total-pages">{totals.totalPagesLabel}</span>
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          disabled={!hasSelection}
          onClick={onShareToChat}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] hover:text-[var(--brand-secondary)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ChatCircleDots weight="bold" aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>Compartir</span>
        </button>
        <button
          type="button"
          disabled={!hasSelection || isNotebookBusy}
          onClick={onExportToNotebook}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-2.5 py-1.5 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Notebook weight="bold" aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>Notebook</span>
        </button>
      </div>
    </section>
  );
}
