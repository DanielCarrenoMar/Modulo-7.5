import {
  CheckSquare,
  Copy,
  Info,
  MagnifyingGlass,
  ShareNetwork,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import { RegisteredInAppBadge } from "./ChatListSidebar.tsx";

interface ChatHeaderProps {
  subtitle: string;
  isGroup: boolean;
  participantCount: number;
  isRegisteredInApp: boolean;
  isSearchOpen: boolean;
  isInfoOpen: boolean;
  selectedCount: number;
  onToggleSearch: () => void;
  onToggleInfo: () => void;
  onToggleSelectionMode: () => void;
  onCopySelected: () => void;
  onForwardSelected: () => void;
  onCancelSelection: () => void;
}

export function ChatHeader({
  subtitle,
  isGroup,
  participantCount,
  isRegisteredInApp,
  isSearchOpen,
  isInfoOpen,
  selectedCount,
  onToggleSearch,
  onToggleInfo,
  onToggleSelectionMode,
  onCopySelected,
  onForwardSelected,
  onCancelSelection,
}: ChatHeaderProps) {
  if (selectedCount > 0) {
    return (
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--surface-border)]/70 bg-[var(--surface-card)] px-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancelSelection}
            aria-label="Cancelar selección"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <X aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
          </button>
          <span className="text-sm font-bold text-[var(--text-primary)]">
            {selectedCount} {selectedCount === 1 ? "seleccionado" : "seleccionados"}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCopySelected}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)]"
          >
            <Copy aria-hidden="true" className="h-4 w-4" />
            Copiar
          </button>
          <button
            type="button"
            onClick={onForwardSelected}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
          >
            <ShareNetwork aria-hidden="true" className="h-4 w-4" weight="bold" />
            Reenviar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--surface-border)]/70 bg-[var(--surface-card)] px-3">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onToggleInfo}
          className="flex min-w-0 items-center gap-2 rounded-xl py-1 pr-2 text-left transition hover:bg-[var(--surface-elevated)]/60"
        >
          {isGroup ? (
            <UsersThree
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-[var(--brand-primary)]"
              weight="bold"
            />
          ) : null}
          {!isGroup && isRegisteredInApp ? <RegisteredInAppBadge /> : null}
          <p className="truncate text-xs font-medium text-[var(--text-secondary)]">
            {isGroup ? `${participantCount} participantes` : subtitle || "Conversación de Canvas"}
          </p>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onToggleSearch}
          aria-label="Buscar en este chat"
          title="Buscar en este chat"
          aria-pressed={isSearchOpen}
          className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition ${
            isSearchOpen
              ? "bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          }`}
        >
          <MagnifyingGlass aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
        </button>

        <button
          type="button"
          onClick={onToggleSelectionMode}
          aria-label="Seleccionar mensajes"
          title="Seleccionar mensajes"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
        >
          <CheckSquare aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
        </button>

        <button
          type="button"
          onClick={onToggleInfo}
          aria-label="Información del chat"
          title="Información del chat"
          aria-pressed={isInfoOpen}
          className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition ${
            isInfoOpen
              ? "bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Info aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
        </button>
      </div>
    </div>
  );
}
