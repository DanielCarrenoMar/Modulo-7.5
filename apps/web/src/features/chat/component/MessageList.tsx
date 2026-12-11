import {
  formatUtcMinus4DateInput,
  parseReplyMessage,
  parseSharedCalendarMessage,
  type SharedCalendarMessagePayload,
} from "@modulo7/shared";
import {
  ArrowBendUpLeft,
  ArrowDown,
  Check,
  Copy,
  FileArrowDown,
  ShareNetwork,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type {
  CanvasConversationAttachment,
  CanvasConversationMessage,
  CanvasConversationParticipant,
} from "../../../lib/canvas/client.ts";
import { LoadingState } from "../../../ui/LoadingState.tsx";
import { formatMessageTime, type MessageDateGroup } from "../chatUtils.ts";
import { ChatMessageContent } from "./ChatMessageContent.tsx";

interface MessageListProps {
  dateGroups: readonly MessageDateGroup[];
  isPending: boolean;
  isNewDraftChat: boolean;
  isGroup: boolean;
  headerTitle: string;
  selfId: number | undefined;
  participants: readonly CanvasConversationParticipant[];
  selectedConversationId: number | null;
  importedCardKeys: Readonly<Record<string, boolean>>;
  selectedMessageIds: ReadonlySet<number>;
  selectionMode: boolean;
  highlightedMessageId: number | null;
  activeSearchMatchId: number | null;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  onRequestImportCalendar: (cardKey: string, payload: SharedCalendarMessagePayload) => void;
  onReplyMessage: (message: CanvasConversationMessage) => void;
  onCopyMessage: (message: CanvasConversationMessage) => void;
  onForwardMessage: (message: CanvasConversationMessage) => void;
  onStartSelectionWithMessage: (messageId: number) => void;
  onToggleSelectMessage: (messageId: number) => void;
  onJumpToMessage: (messageId: number) => void;
  onDownloadAttachment: (attachment: CanvasConversationAttachment) => void;
}

const LONG_PRESS_DURATION_MS = 450;
const LONG_PRESS_MOVE_THRESHOLD_PX = 8;

export function MessageList({
  dateGroups,
  isPending,
  isNewDraftChat,
  isGroup,
  headerTitle,
  selfId,
  participants,
  selectedConversationId,
  importedCardKeys,
  selectedMessageIds,
  selectionMode,
  highlightedMessageId,
  activeSearchMatchId,
  messagesEndRef,
  scrollContainerRef,
  onRequestImportCalendar,
  onReplyMessage,
  onCopyMessage,
  onForwardMessage,
  onStartSelectionWithMessage,
  onToggleSelectMessage,
  onJumpToMessage,
  onDownloadAttachment,
}: MessageListProps) {
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const participantNames = new Map<number, string>(participants.map((p) => [p.id, p.name]));
  const totalMessages = dateGroups.reduce((acc, g) => acc + g.items.length, 0);

  function clearLongPressTimer() {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  }

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  function handleBubblePointerDown(event: PointerEvent<HTMLDivElement>, messageId: number) {
    if (selectionMode || event.button > 0) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, select")) {
      return;
    }
    clearLongPressTimer();
    pressOriginRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      pressOriginRef.current = null;
      onStartSelectionWithMessage(messageId);
    }, LONG_PRESS_DURATION_MS);
  }

  function handleBubblePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!pressOriginRef.current || longPressTimerRef.current === null) {
      return;
    }
    const dx = Math.abs(event.clientX - pressOriginRef.current.x);
    const dy = Math.abs(event.clientY - pressOriginRef.current.y);
    if (dx > LONG_PRESS_MOVE_THRESHOLD_PX || dy > LONG_PRESS_MOVE_THRESHOLD_PX) {
      clearLongPressTimer();
    }
  }

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) {
      return;
    }
    const checkScroll = () => {
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      setShowScrollBottom(distanceFromBottom > 160);
    };
    checkScroll();
    el.addEventListener("scroll", checkScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", checkScroll);
    };
  }, [scrollContainerRef]);

  function handleScrollToBottom() {
    messagesEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }

  return (
    <div className="relative min-h-0 flex-1 bg-[var(--surface-bg)]">
      <div
        ref={scrollContainerRef}
        className="h-full overflow-y-auto px-3 py-3 sm:px-4"
        style={{
          backgroundImage:
            "radial-gradient(color-mix(in srgb, var(--brand-primary) 7%, transparent) 1px, transparent 1px)",
          backgroundSize: "18px 18px",
        }}
      >
        {isPending ? (
          <LoadingState compact label="Cargando mensajes..." />
        ) : totalMessages === 0 ? (
          <div className="flex h-full min-h-40 items-center justify-center">
            <p className="rounded-full border border-[var(--surface-border)]/70 bg-[var(--surface-card)]/90 px-4 py-1.5 text-xs text-[var(--text-secondary)] backdrop-blur-xs">
              {isNewDraftChat
                ? `Envía un mensaje para iniciar la conversación con ${headerTitle}.`
                : "No hay mensajes aún."}
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col">
            {dateGroups.map((group) => (
              <div key={group.dayKey} id={`chat-date-${group.dayKey}`} className="flex flex-col">
                <div className="sticky top-2 z-10 my-2 flex justify-center">
                  <span className="rounded-full border border-[var(--surface-border)]/60 bg-[var(--surface-card)]/85 px-3 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] shadow-xs backdrop-blur-md">
                    {group.label}
                  </span>
                </div>

                {group.items.map(({ message: msg, isFirstInGroup, isLastInGroup }) => {
                  const isMine = selfId !== undefined && msg.author_id === selfId;
                  const { reply, text: textWithoutReply } = parseReplyMessage(msg.body);
                  const sharedCalendar = parseSharedCalendarMessage(textWithoutReply);
                  const cardKey = `${selectedConversationId}:${msg.id}`;
                  const isImported = Boolean(importedCardKeys[cardKey]);
                  const isSelected = selectedMessageIds.has(msg.id);
                  const isHighlighted =
                    highlightedMessageId === msg.id || activeSearchMatchId === msg.id;
                  const senderName = participantNames.get(msg.author_id) ?? "Participante";

                  const bubbleCorners = isMine
                    ? `${isFirstInGroup ? "rounded-tr-2xl" : "rounded-tr-md"} ${
                        isLastInGroup ? "rounded-br-[4px]" : "rounded-br-md"
                      } rounded-l-2xl`
                    : `${isFirstInGroup ? "rounded-tl-2xl" : "rounded-tl-md"} ${
                        isLastInGroup ? "rounded-bl-[4px]" : "rounded-bl-md"
                      } rounded-r-2xl`;

                  return (
                    <div
                      key={msg.id}
                      id={`message-${msg.id}`}
                      className={`group flex items-end gap-2 ${isFirstInGroup ? "mt-2.5" : "mt-0.5"} ${
                        isMine ? "justify-end" : "justify-start"
                      } ${isHighlighted ? "rounded-xl ring-2 ring-[var(--brand-primary)]/60" : ""}`}
                    >
                      {selectionMode ? (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleSelectMessage(msg.id);
                          }}
                          aria-label={isSelected ? "Deseleccionar mensaje" : "Seleccionar mensaje"}
                          className={`mb-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                            isSelected
                              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                              : "border-[var(--surface-border)] bg-[var(--surface-card)]"
                          }`}
                        >
                          {isSelected ? <Check aria-hidden="true" className="h-3 w-3" /> : null}
                        </button>
                      ) : null}

                      <div
                        onPointerDown={(e) => {
                          handleBubblePointerDown(e, msg.id);
                        }}
                        onPointerMove={handleBubblePointerMove}
                        onPointerUp={clearLongPressTimer}
                        onPointerCancel={clearLongPressTimer}
                        onPointerLeave={clearLongPressTimer}
                        className={`relative max-w-[85%] space-y-1.5 px-3.5 py-2 text-sm shadow-xs select-text sm:max-w-[75%] ${bubbleCorners} ${
                          isMine
                            ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                            : "border border-[var(--surface-border)]/80 bg-[var(--surface-card)] text-[var(--text-primary)]"
                        }`}
                      >
                        {isGroup && !isMine && isFirstInGroup ? (
                          <p className="text-[11px] font-bold text-[var(--brand-secondary)]">
                            {senderName}
                          </p>
                        ) : null}

                        {reply ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onJumpToMessage(reply.messageId);
                            }}
                            className={`EmbeddedMessage flex w-full flex-col rounded-lg border-l-3 px-2.5 py-1.5 text-left text-xs transition ${
                              isMine
                                ? "border-white/80 bg-black/15 text-[var(--brand-primary-fg)] hover:bg-black/25"
                                : "border-[var(--brand-primary)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                            }`}
                          >
                            <span className="truncate font-bold">{reply.authorName}</span>
                            <span className="truncate opacity-85">
                              {reply.preview || "Mensaje citado"}
                            </span>
                          </button>
                        ) : null}

                        {sharedCalendar ? (
                          <div className="space-y-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3 text-left text-[var(--text-primary)]">
                            <p className="text-xs font-bold text-[var(--brand-secondary)]">
                              {sharedCalendar.calendarName || "Calendario compartido"}
                            </p>
                            <ul className="space-y-1 text-xs">
                              {sharedCalendar.events.map((evt, idx) => (
                                <li key={`${evt.title}-${idx}`} className="flex flex-col">
                                  <span className="font-semibold">{evt.title}</span>
                                  <span className="text-[11px] text-[var(--text-secondary)]">
                                    {formatUtcMinus4DateInput(evt.dueAt) || evt.dueAt}
                                    {evt.courseName ? ` · ${evt.courseName}` : ""}
                                    {typeof evt.weightPercent === "number"
                                      ? ` · ${evt.weightPercent}%`
                                      : ""}
                                  </span>
                                </li>
                              ))}
                            </ul>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRequestImportCalendar(cardKey, sharedCalendar);
                              }}
                              className="w-full rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
                            >
                              {isImported ? "Agregado al calendario" : "Agregar al calendario"}
                            </button>
                          </div>
                        ) : textWithoutReply ? (
                          <ChatMessageContent text={textWithoutReply} isMine={isMine} />
                        ) : null}

                        {msg.attachments && msg.attachments.length > 0 ? (
                          <ul className="space-y-1 pt-0.5">
                            {msg.attachments.map((att) => (
                              <li key={att.id}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDownloadAttachment(att);
                                  }}
                                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                                    isMine
                                      ? "bg-black/15 hover:bg-black/25"
                                      : "border border-[var(--surface-border)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)]"
                                  }`}
                                >
                                  <FileArrowDown aria-hidden="true" className="h-4 w-4 shrink-0" />
                                  <span className="truncate">
                                    {att.display_name || att.filename || `Archivo #${att.id}`}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : null}

                        <div className="flex items-center justify-end gap-2">
                          {!selectionMode ? (
                            <div className="flex items-center gap-1 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
                              <button
                                type="button"
                                onClick={() => {
                                  onReplyMessage(msg);
                                }}
                                aria-label="Responder mensaje"
                                title="Responder"
                                className="rounded p-0.5 opacity-80 hover:opacity-100"
                              >
                                <ArrowBendUpLeft aria-hidden="true" className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onCopyMessage(msg);
                                }}
                                aria-label="Copiar mensaje"
                                title="Copiar"
                                className="rounded p-0.5 opacity-80 hover:opacity-100"
                              >
                                <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onForwardMessage(msg);
                                }}
                                aria-label="Reenviar mensaje"
                                title="Reenviar"
                                className="rounded p-0.5 opacity-80 hover:opacity-100"
                              >
                                <ShareNetwork aria-hidden="true" className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : null}

                          <p
                            className={`text-[10px] ${
                              isMine ? "opacity-80" : "text-[var(--text-secondary)]"
                            }`}
                          >
                            {formatMessageTime(msg.created_at)}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {showScrollBottom ? (
        <button
          type="button"
          onClick={handleScrollToBottom}
          aria-label="Ir al final"
          title="Ir al final"
          className="absolute right-4 bottom-4 z-20 inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] shadow-md transition hover:bg-[var(--surface-elevated)] active:scale-95"
        >
          <ArrowDown aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
        </button>
      ) : null}
    </div>
  );
}
