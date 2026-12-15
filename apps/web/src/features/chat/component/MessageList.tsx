import {
  formatUtcMinus4DateInput,
  parseReplyMessage,
  parseSharedCalendarMessage,
  type SharedCalendarMessagePayload,
} from "@modulo7/shared";
import { ArrowDown, Check, FileArrowDown } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type {
  CanvasConversationAttachment,
  CanvasConversationParticipant,
} from "../../../lib/canvas/canvasRepository.ts";
import { LoadingState } from "../../../component/LoadingState.tsx";
import { formatMessageTime, type MessageDateGroup } from "../../../lib/domain/chatUtils.ts";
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
  onStartSelectionWithMessage: (messageId: number) => void;
  onToggleSelectMessage: (messageId: number) => void;
  onJumpToMessage: (messageId: number) => void;
  onDownloadAttachment: (attachment: CanvasConversationAttachment) => void;
}

const LONG_PRESS_DURATION_MS = 450;
const LONG_PRESS_MOVE_THRESHOLD_PX = 8;
const MAX_SHARED_CALENDAR_PREVIEW_EVENTS = 4;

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
    <div className="relative min-h-0 min-w-0 flex-1 bg-[var(--surface-bg)]">
      <div
        ref={scrollContainerRef}
        className="h-full overflow-x-hidden overflow-y-auto px-3 py-3 sm:px-4"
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
          <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col">
            {dateGroups.map((group) => (
              <div
                key={group.dayKey}
                id={`chat-date-${group.dayKey}`}
                className="flex min-w-0 flex-col"
              >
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
                      onPointerDown={(e) => {
                        handleBubblePointerDown(e, msg.id);
                      }}
                      onPointerMove={handleBubblePointerMove}
                      onPointerUp={clearLongPressTimer}
                      onPointerCancel={clearLongPressTimer}
                      onPointerLeave={clearLongPressTimer}
                      className={`group relative flex min-w-0 items-end rounded-xl px-1.5 py-0.5 transition-all duration-200 ease-out ${isFirstInGroup ? "mt-2" : "mt-0.5"} ${
                        isMine ? "justify-end" : "justify-start"
                      } ${isSelected ? "bg-[var(--brand-primary-soft)]/55" : ""} ${
                        isHighlighted ? "ring-2 ring-[var(--brand-primary)]/60" : ""
                      } ${selectionMode ? "cursor-pointer select-none" : ""}`}
                    >
                      {selectionMode ? (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleSelectMessage(msg.id);
                          }}
                          aria-label={
                            isSelected
                              ? "Deseleccionar mensaje completo"
                              : "Seleccionar mensaje completo"
                          }
                          aria-pressed={isSelected}
                          className="absolute inset-0 z-10 cursor-pointer rounded-xl bg-transparent"
                        />
                      ) : null}

                      <span
                        aria-hidden="true"
                        className={`mb-1 inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border transition-all duration-200 ease-out ${
                          selectionMode
                            ? "mr-2 h-5 w-5 scale-100 opacity-100"
                            : "mr-0 h-5 w-0 scale-50 border-transparent opacity-0"
                        } ${
                          isSelected
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                            : "border-[var(--surface-border)] bg-[var(--surface-card)]"
                        }`}
                      >
                        <Check
                          aria-hidden="true"
                          className={`h-3 w-3 transition-transform duration-150 ${
                            isSelected ? "scale-100" : "scale-0"
                          }`}
                        />
                      </span>

                      <div
                        className={`relative min-w-0 max-w-[85%] space-y-1.5 overflow-hidden break-words px-3.5 py-2 text-sm shadow-xs select-text sm:max-w-[75%] ${bubbleCorners} ${
                          isMine
                            ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                            : "border border-[var(--surface-border)]/80 bg-[var(--surface-card)] text-[var(--text-primary)]"
                        } ${selectionMode ? "select-none" : ""}`}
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
                            className={`EmbeddedMessage flex w-full min-w-0 flex-col overflow-hidden rounded-lg border-l-3 px-2.5 py-1.5 text-left text-xs transition ${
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
                              {sharedCalendar.events
                                .slice(0, MAX_SHARED_CALENDAR_PREVIEW_EVENTS)
                                .map((evt, idx) => (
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
                            {sharedCalendar.events.length > MAX_SHARED_CALENDAR_PREVIEW_EVENTS ? (
                              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                                {`y ${sharedCalendar.events.length - MAX_SHARED_CALENDAR_PREVIEW_EVENTS} más...`}
                              </p>
                            ) : null}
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
                                  className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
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

                        <p
                          className={`text-right text-[10px] ${
                            isMine ? "opacity-80" : "text-[var(--text-secondary)]"
                          }`}
                        >
                          {formatMessageTime(msg.created_at)}
                        </p>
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
