import {
  ArrowBendUpLeft,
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
  onReplySelected: () => void;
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
  onReplySelected,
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
            {selectedCount} {selectedCount === 1 ? "mensaje" : "mensajes"}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {selectedCount === 1 ? (
            <button
              type="button"
              onClick={onReplySelected}
              aria-label="Responder"
              title="Responder"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
            >
              <ArrowBendUpLeft aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onCopySelected}
            aria-label="Copiar"
            title="Copiar"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <Copy aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
          </button>
          <button
            type="button"
            onClick={onForwardSelected}
            aria-label="Reenviar"
            title="Reenviar"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
          >
            <ShareNetwork aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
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
