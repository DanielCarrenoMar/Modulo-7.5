import { MagnifyingGlass, X } from "@phosphor-icons/react";
import { useState, type FormEvent } from "react";
import { Card } from "../../../component/Card.tsx";
import type { ExtraChatRecipient } from "./ChatListSidebar.tsx";

interface NewGroupModalProps {
  contacts: readonly ExtraChatRecipient[];
  isSending: boolean;
  onCreateConversation: (input: { recipientIds: string[]; subject?: string; body: string }) => void;
  onClose: () => void;
}

export function NewGroupModal({
  contacts,
  isSending,
  onCreateConversation,
  onClose,
}: NewGroupModalProps) {
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  const normalized = search.trim().toLowerCase();
  const filteredContacts = contacts.filter((c) =>
    (c.full_name || c.name).toLowerCase().includes(normalized),
  );
  const chosenIds = Object.entries(selectedIds)
    .filter(([, checked]) => checked)
    .map(([id]) => id);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosenIds.length === 0 || body.trim().length === 0 || isSending) {
      return;
    }
    onCreateConversation({
      recipientIds: chosenIds,
      ...(subject.trim() ? { subject: subject.trim() } : {}),
      body: body.trim(),
    });
  }

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="new-group-modal-title"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
    >
      <Card className="w-full max-w-md space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="new-group-modal-title" className="text-base font-bold text-[var(--text-primary)]">
            Nuevo grupo o mensaje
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

        <form onSubmit={handleSubmit} className="space-y-3">
          {chosenIds.length > 1 ? (
            <input
              type="text"
              value={subject}
              onChange={(e) => {
                setSubject(e.target.value);
              }}
              placeholder="Nombre o asunto del grupo (opcional)"
              className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
            />
          ) : null}

          <div className="relative">
            <MagnifyingGlass
              weight="fill"
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
              }}
              placeholder="Buscar participantes..."
              className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] py-2 pr-3 pl-9 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
            />
          </div>

          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-[var(--surface-border)] p-2">
            {filteredContacts.map((contact) => {
              const idStr = String(contact.id);
              return (
                <li key={idStr}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedIds[idStr])}
                      onChange={(e) => {
                        setSelectedIds((prev) => ({ ...prev, [idStr]: e.target.checked }));
                      }}
                    />
                    <span className="truncate">{contact.full_name || contact.name}</span>
                  </label>
                </li>
              );
            })}
            {filteredContacts.length === 0 ? (
              <li className="py-2 text-center text-xs text-[var(--text-secondary)]">
                No se encontraron contactos.
              </li>
            ) : null}
          </ul>

          <textarea
            rows={2}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
            }}
            placeholder="Primer mensaje..."
            className="w-full resize-none rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
          />

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--surface-border)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={chosenIds.length === 0 || body.trim().length === 0 || isSending}
              className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
            >
              Crear chat ({chosenIds.length})
            </button>
          </div>
        </form>
      </Card>
    </dialog>
  );
}
