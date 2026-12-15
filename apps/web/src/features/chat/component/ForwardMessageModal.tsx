import { MagnifyingGlass, X } from "@phosphor-icons/react";
import { useState } from "react";
import type { CanvasConversation } from "../../../lib/canvas/canvasRepository.ts";
import { Card } from "../../../component/Card.tsx";
import { getConversationDisplayTitle } from "../../../lib/domain/chatUtils.ts";
import type { ExtraChatRecipient } from "./ChatListSidebar.tsx";

interface ForwardMessageModalProps {
  messageCount: number;
  conversations: readonly CanvasConversation[];
  extraRecipients: readonly ExtraChatRecipient[];
  selfId: number | undefined;
  isSending: boolean;
  onForwardToConversation: (conversationId: number) => void;
  onForwardToRecipient: (recipientId: string) => void;
  onClose: () => void;
}

export function ForwardMessageModal({
  messageCount,
  conversations,
  extraRecipients,
  selfId,
  isSending,
  onForwardToConversation,
  onForwardToRecipient,
  onClose,
}: ForwardMessageModalProps) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();

  const matchingConvs = conversations.filter((conv) =>
    getConversationDisplayTitle(conv, selfId).toLowerCase().includes(normalized),
  );
  const matchingRecipients = extraRecipients.filter((r) =>
    (r.full_name || r.name).toLowerCase().includes(normalized),
  );

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="forward-message-title"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
    >
      <Card className="w-full max-w-md space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="forward-message-title" className="text-base font-bold text-[var(--text-primary)]">
            Reenviar {messageCount} {messageCount === 1 ? "mensaje" : "mensajes"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <div className="relative">
          <MagnifyingGlass
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
            placeholder="Buscar destinatario..."
            className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] py-2 pr-3 pl-9 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
          />
        </div>

        <ul className="max-h-64 divide-y divide-[var(--surface-border)]/60 overflow-y-auto rounded-xl border border-[var(--surface-border)]">
          {matchingConvs.map((conv) => (
            <li key={`fwd-conv-${conv.id}`}>
              <button
                type="button"
                disabled={isSending}
                onClick={() => {
                  onForwardToConversation(conv.id);
                }}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] disabled:opacity-50"
              >
                <span className="truncate">{getConversationDisplayTitle(conv, selfId)}</span>
                <span className="text-[11px] text-[var(--brand-primary)]">Enviar</span>
              </button>
            </li>
          ))}
          {matchingRecipients.map((recipient) => (
            <li key={`fwd-user-${String(recipient.id)}`}>
              <button
                type="button"
                disabled={isSending}
                onClick={() => {
                  onForwardToRecipient(String(recipient.id));
                }}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] disabled:opacity-50"
              >
                <span className="truncate">{recipient.full_name || recipient.name}</span>
                <span className="text-[11px] text-[var(--brand-primary)]">Nuevo chat</span>
              </button>
            </li>
          ))}
          {matchingConvs.length === 0 && matchingRecipients.length === 0 ? (
            <li className="px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
              Sin destinatarios coincidentes.
            </li>
          ) : null}
        </ul>
      </Card>
    </dialog>
  );
}
