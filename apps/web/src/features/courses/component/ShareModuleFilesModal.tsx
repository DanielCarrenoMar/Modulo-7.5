import type { CanvasFile } from "@modulo7/shared";
import { ChatCircleDots, MagnifyingGlass, Users, X } from "@phosphor-icons/react";
import { useState } from "react";
import { Card } from "../../../component/Card.tsx";
import { createCanvasRepository } from "../../../lib/canvas/canvasRepository.ts";
import { useCoursePeople } from "../../../lib/canvas/canvasService.ts";
import {
  invalidateChatConversations,
  useChatConversations,
} from "../../../lib/domain/chatSharedService.ts";
import { getConversationDisplayTitle } from "../../../lib/domain/chatUtils.ts";
import { getErrorMessage, toast } from "../../../lib/ui/toast/toastStore.ts";
import { useUserProfile } from "../../chat/chatService.ts";
import {
  buildSharedFilesChatMessage,
  type SelectionTotals,
} from "../moduleSelectionUtils.ts";

type ShareTargetTab = "general" | "course";

interface ShareModuleFilesModalProps {
  token: string;
  courseId: number;
  courseName: string;
  selectedFiles: readonly CanvasFile[];
  totals: SelectionTotals;
  onClose: () => void;
  onShared: () => void;
}

export function ShareModuleFilesModal({
  token,
  courseId,
  courseName,
  selectedFiles,
  totals,
  onClose,
  onShared,
}: ShareModuleFilesModalProps) {
  const [targetTab, setTargetTab] = useState<ShareTargetTab>("general");
  const [searchQuery, setSearchQuery] = useState("");
  const [note, setNote] = useState("");
  const [isSending, setIsSending] = useState(false);

  const profileQuery = useUserProfile(token);
  const selfId = profileQuery.data?.id;
  const conversationsQuery = useChatConversations(token, { enabled: Boolean(token) });
  const peopleQuery = useCoursePeople(token, courseId, {
    enabled: Boolean(token) && Number.isFinite(courseId) && targetTab === "course",
  });

  const normalized = searchQuery.trim().toLowerCase();
  const conversations = (conversationsQuery.data ?? []).filter((conv) =>
    getConversationDisplayTitle(conv, selfId).toLowerCase().includes(normalized),
  );
  const people = (peopleQuery.data ?? []).filter((person) => {
    if (selfId !== undefined && person.id === selfId) {
      return false;
    }
    const name = (person.name || person.short_name || "").toLowerCase();
    return name.includes(normalized);
  });

  async function handleSendToConversation(conversationId: number, targetTitle: string) {
    if (isSending || selectedFiles.length === 0) {
      return;
    }
    setIsSending(true);
    try {
      const body = buildSharedFilesChatMessage(courseName, courseId, selectedFiles, note);
      await createCanvasRepository(token).addConversationMessage(conversationId, body);
      await invalidateChatConversations(token);
      toast.info(`Archivos compartidos en "${targetTitle}".`);
      onShared();
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudieron compartir los archivos por chat."));
    } finally {
      setIsSending(false);
    }
  }

  async function handleSendToPerson(recipientId: number, recipientName: string) {
    if (isSending || selectedFiles.length === 0) {
      return;
    }
    setIsSending(true);
    try {
      const body = buildSharedFilesChatMessage(courseName, courseId, selectedFiles, note);
      const subject =
        selectedFiles.length === 1
          ? `Archivo de ${courseName}`
          : `${selectedFiles.length} archivos de ${courseName}`;
      await createCanvasRepository(token).createConversation([String(recipientId)], body, subject);
      await invalidateChatConversations(token);
      toast.info(`Archivos enviados a ${recipientName}.`);
      onShared();
    } catch (error) {
      toast.error(getErrorMessage(error, "No se pudieron enviar los archivos por chat."));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="share-module-files-title"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none max-h-none items-end justify-center border-0 bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:px-4 sm:py-6"
    >
      <Card className="flex max-h-[90dvh] w-full max-w-md flex-col gap-3 rounded-b-none sm:rounded-b-2xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2
              id="share-module-files-title"
              className="text-base font-bold text-[var(--text-primary)]"
            >
              Compartir por chat
            </h2>
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-secondary)]">
              <span>{totals.count === 1 ? "1 archivo" : `${totals.count} archivos`}</span>
              <span className="tabular-nums">{totals.totalMegabytesLabel}</span>
              {totals.hasKnownPages ? (
                <span className="tabular-nums">{totals.totalPagesLabel}</span>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            disabled={isSending}
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Mensaje opcional
          </span>
          <textarea
            rows={2}
            value={note}
            disabled={isSending}
            onChange={(event) => {
              setNote(event.target.value);
            }}
            placeholder="Añade un comentario junto a los archivos..."
            className="w-full resize-none rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--brand-primary)] focus:outline-none disabled:opacity-50"
          />
        </label>

        <div
          role="tablist"
          aria-label="Destino del chat"
          className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-elevated)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={targetTab === "general"}
            onClick={() => {
              setTargetTab("general");
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              targetTab === "general"
                ? "bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <ChatCircleDots weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Chat general</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={targetTab === "course"}
            onClick={() => {
              setTargetTab("course");
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              targetTab === "course"
                ? "bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Users weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Personas del curso</span>
          </button>
        </div>

        <div className="relative">
          <MagnifyingGlass
            weight="fill"
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
          />
          <input
            type="search"
            value={searchQuery}
            disabled={isSending}
            onChange={(event) => {
              setSearchQuery(event.target.value);
            }}
            placeholder={
              targetTab === "general" ? "Buscar conversación..." : "Buscar persona del curso..."
            }
            className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-bg)] py-2 pr-3 pl-9 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none disabled:opacity-50"
          />
        </div>

        <ul className="max-h-60 min-h-0 flex-1 divide-y divide-[var(--surface-border)]/60 overflow-y-auto rounded-xl border border-[var(--surface-border)]">
          {targetTab === "general" ? (
            conversationsQuery.isPending ? (
              <li className="px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
                Cargando conversaciones...
              </li>
            ) : conversations.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
                No hay conversaciones coincidentes.
              </li>
            ) : (
              conversations.map((conv) => {
                const title = getConversationDisplayTitle(conv, selfId);
                return (
                  <li key={`share-conv-${conv.id}`}>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => {
                        void handleSendToConversation(conv.id, title);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-elevated)] disabled:opacity-50"
                    >
                      <span className="truncate">{title}</span>
                      <span className="shrink-0 text-[11px] text-[var(--brand-primary)]">
                        {isSending ? "Enviando..." : "Enviar"}
                      </span>
                    </button>
                  </li>
                );
              })
            )
          ) : peopleQuery.isPending ? (
            <li className="px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
              Cargando personas del curso...
            </li>
          ) : people.length === 0 ? (
            <li className="px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
              No hay personas coincidentes en este curso.
            </li>
          ) : (
            people.map((person) => {
              const displayName = person.name || person.short_name || `Usuario ${person.id}`;
              return (
                <li key={`share-person-${person.id}`}>
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => {
                      void handleSendToPerson(person.id, displayName);
                    }}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-elevated)] disabled:opacity-50"
                  >
                    <span className="truncate">{displayName}</span>
                    <span className="shrink-0 text-[11px] text-[var(--brand-primary)]">
                      {isSending ? "Enviando..." : "Enviar"}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </Card>
    </dialog>
  );
}
