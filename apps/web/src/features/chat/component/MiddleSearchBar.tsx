import { Calendar, CaretDown, CaretUp, MagnifyingGlass, X } from "@phosphor-icons/react";
import type { CanvasConversationParticipant } from "../../../lib/canvas/canvasRepository.ts";

interface MiddleSearchBarProps {
  query: string;
  onQueryChange: (value: string) => void;
  authorId: number | null;
  onAuthorIdChange: (authorId: number | null) => void;
  participants: readonly CanvasConversationParticipant[];
  selfId: number | undefined;
  availableDates: ReadonlyArray<{ dayKey: string; label: string }>;
  onJumpToDate: (dayKey: string) => void;
  matchCount: number;
  activeMatchIndex: number;
  onPrevMatch: () => void;
  onNextMatch: () => void;
  onClose: () => void;
}

export function MiddleSearchBar({
  query,
  onQueryChange,
  authorId,
  onAuthorIdChange,
  participants,
  selfId,
  availableDates,
  onJumpToDate,
  matchCount,
  activeMatchIndex,
  onPrevMatch,
  onNextMatch,
  onClose,
}: MiddleSearchBarProps) {
  return (
    <div
      id="MiddleSearch"
      className="shrink-0 space-y-2 border-b border-[var(--surface-border)]/70 bg-[var(--surface-card)]/95 px-3 py-2 backdrop-blur-xs"
    >
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <MagnifyingGlass
            weight="fill"
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
          />
          <input
            type="search"
            aria-label="Buscar mensajes en el chat"
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value);
            }}
            placeholder="Buscar mensajes..."
            className="w-full rounded-full border border-[var(--surface-border)] bg-[var(--surface-bg)] py-1.5 pr-3 pl-9 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--brand-primary)] focus:outline-none"
          />
        </div>

        <span className="shrink-0 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
          {matchCount > 0 ? `${activeMatchIndex + 1} / ${matchCount}` : "0 / 0"}
        </span>

        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onPrevMatch}
          aria-label="Resultado anterior"
          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--surface-border)] text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] disabled:opacity-40"
        >
          <CaretUp aria-hidden="true" className="h-3.5 w-3.5" weight="bold" />
        </button>

        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onNextMatch}
          aria-label="Siguiente resultado"
          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--surface-border)] text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] disabled:opacity-40"
        >
          <CaretDown aria-hidden="true" className="h-3.5 w-3.5" weight="bold" />
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar búsqueda"
          className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
        >
          <X aria-hidden="true" className="h-4 w-4" weight="bold" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
          <span>Autor:</span>
          <select
            aria-label="Filtrar por usuario"
            value={authorId === null ? "" : String(authorId)}
            onChange={(e) => {
              const val = e.target.value;
              onAuthorIdChange(val ? Number(val) : null);
            }}
            className="rounded-lg border border-[var(--surface-border)] bg-[var(--surface-bg)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
          >
            <option value="">Todos</option>
            {participants.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {selfId !== undefined && p.id === selfId ? `${p.name} (Yo)` : p.name}
              </option>
            ))}
          </select>
        </label>

        {availableDates.length > 0 ? (
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
            <select
              aria-label="Saltar a fecha"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  onJumpToDate(e.target.value);
                }
              }}
              className="rounded-lg border border-[var(--surface-border)] bg-[var(--surface-bg)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
            >
              <option value="">Ir a fecha...</option>
              {availableDates.map((d) => (
                <option key={d.dayKey} value={d.dayKey}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
    </div>
  );
}
