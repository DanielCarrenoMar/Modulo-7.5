import { Checks, MagnifyingGlass } from "@phosphor-icons/react";
import type { CanvasConversation } from "../../../lib/canvas/client.ts";
import { EmptyState } from "../../../ui/EmptyState.tsx";
import { LoadingState } from "../../../ui/LoadingState.tsx";
import {
  formatMessageTime,
  getConversationDisplayTitle,
  getConversationPreviewText,
  getOtherParticipant,
  isGroupConversation,
} from "../chatUtils.ts";
import { ChatUserItem, RegisteredInAppBadge } from "./ChatUserItem.tsx";

export { RegisteredInAppBadge };

export interface ExtraChatRecipient {
  id: string | number;
  name: string;
  full_name?: string;
  avatar_url?: string | null;
  registered_in_app?: boolean;
}

interface ChatListSidebarProps {
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  conversations: readonly CanvasConversation[];
  extraRecipients: readonly ExtraChatRecipient[];
  selectedConversationId: number | null;
  selfId: number | undefined;
  isLoading: boolean;
  unreadCount: number;
  isMarkingAllRead: boolean;
  onMarkAllRead: () => void;
  onOpenNewGroup: () => void;
  onSelectConversation: (conversationId: number) => void;
  onSelectRecipient: (recipient: ExtraChatRecipient) => void;
}



export function ChatListSidebar({
  searchQuery,
  onSearchQueryChange,
  conversations,
  extraRecipients,
  selectedConversationId,
  selfId,
  isLoading,
  unreadCount,
  isMarkingAllRead,
  onMarkAllRead,
  onOpenNewGroup,
  onSelectConversation,
  onSelectRecipient,
}: ChatListSidebarProps) {
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const hasVisibleEntries = conversations.length > 0 || extraRecipients.length > 0;

  return (
    <div
      id="LeftColumn"
      className="relative flex h-full min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden bg-[var(--surface-card)]"
    >
      {/* Telegram-style left header: search + quick actions */}
      <div className="shrink-0 space-y-2 border-b border-[var(--surface-border)]/70 p-3">
        <div className="relative w-full">
          <MagnifyingGlass
            aria-hidden="true"
            weight="bold"
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
          />
          <input
            type="search"
            aria-label="Buscar personas o chats"
            value={searchQuery}
            onChange={(e) => {
              onSearchQueryChange(e.target.value);
            }}
            placeholder="Buscar personas o chats..."
            className="w-full rounded-full border border-[var(--surface-border)] bg-[var(--surface-bg)] py-2 pr-3.5 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--brand-primary)] focus:outline-none"
          />
        </div>

        {unreadCount > 0 ? (
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              {unreadCount} {unreadCount === 1 ? "chat sin leer" : "chats sin leer"}
            </span>
            <button
              type="button"
              disabled={isMarkingAllRead}
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--brand-primary)] transition hover:bg-[var(--brand-primary-soft)] disabled:opacity-50"
            >
              <Checks aria-hidden="true" className="h-3.5 w-3.5" weight="bold" />
              Marcar todos como leídos
            </button>
          </div>
        ) : null}
      </div>

      {/* Scrollable chat list */}
      <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto p-1.5 pb-20">
        {isLoading ? (
          <div className="p-3">
            <LoadingState label="Cargando conversaciones..." />
          </div>
        ) : !hasVisibleEntries ? (
          <div className="p-3">
            <EmptyState
              title="Sin resultados"
              description={
                normalizedSearch
                  ? "No se encontraron personas ni conversaciones con ese nombre."
                  : "No hay conversaciones ni contactos disponibles."
              }
            />
          </div>
        ) : (
          <ul className="space-y-0.5">
            {conversations.map((conv) => {
              const other = getOtherParticipant(conv, selfId);
              const isGroup = isGroupConversation(conv);
              const displayName = getConversationDisplayTitle(conv, selfId);
              const isUnread = conv.workflow_state === "unread";
              const isActive = selectedConversationId === conv.id;
              const previewText = getConversationPreviewText(conv.last_message);

              return (
                <ChatUserItem
                  key={`conv-${conv.id}`}
                  name={displayName}
                  avatarUrl={other?.avatar_url}
                  subtitle={previewText || "Sin mensajes"}
                  timestamp={formatMessageTime(conv.last_message_at)}
                  isGroup={isGroup}
                  isActive={isActive}
                  isUnread={isUnread}
                  registeredInApp={!isGroup && Boolean(other?.registered_in_app)}
                  avatarSize="lg"
                  onClick={() => {
                    onSelectConversation(conv.id);
                  }}
                />
              );
            })}

            {extraRecipients.length > 0 ? (
              <li className="px-3 pt-2.5 pb-1 text-[11px] font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                Contactos
              </li>
            ) : null}

            {extraRecipients.map((recipient) => {
              const displayName = recipient.full_name || recipient.name;
              return (
                <ChatUserItem
                  key={`user-${String(recipient.id)}`}
                  name={displayName}
                  avatarUrl={recipient.avatar_url}
                  subtitle="Iniciar conversación"
                  registeredInApp={Boolean(recipient.registered_in_app)}
                  avatarSize="md"
                  onClick={() => {
                    onSelectRecipient(recipient);
                  }}
                />
              );
            })}
          </ul>
        )}
      </div>

      {/* Botón flotante para crear grupos (deshabilitado por ahora)
      <button
        type="button"
        onClick={onOpenNewGroup}
        aria-label="Crear grupo"
        title="Crear grupo"
        className="absolute right-4 bottom-4 z-10 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] shadow-lg transition hover:bg-[var(--brand-primary-hover)] active:scale-95"
      >
        <UsersThree aria-hidden="true" className="h-6 w-6" weight="bold" />
      </button>
      */}
    </div>
  );
}
