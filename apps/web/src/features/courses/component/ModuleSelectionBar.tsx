import { ChatCircleDots, Notebook, X } from "@phosphor-icons/react";
import { Button } from "../../../component/Button.tsx";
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
          <p className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span data-testid="selection-total-mb" className="tabular-nums">
              {totals.totalMegabytesLabel}
            </span>
            <span data-testid="selection-total-pages" className="tabular-nums">
              {totals.totalPagesLabel}
            </span>
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="secondary"
          disabled={!hasSelection}
          icon={<ChatCircleDots weight="bold" className="h-4 w-4" />}
          onClick={onShareToChat}
        >
          Compartir
        </Button>
        <Button
          variant="primary"
          disabled={!hasSelection || isNotebookBusy}
          icon={<Notebook weight="bold" className="h-4 w-4" />}
          onClick={onExportToNotebook}
        >
          Notebook
        </Button>
      </div>
    </section>
  );
}
