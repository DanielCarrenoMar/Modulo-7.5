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
  DotsThree,
  FileArrowDown,
  X,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type {
  CanvasConversationAttachment,
  CanvasConversationMessage,
  CanvasConversationParticipant,
} from "../../../lib/canvas/canvasRepository.ts";
import { LoadingState } from "../../../component/LoadingState.tsx";
import { formatMessageTime, type MessageDateGroup } from "../../../lib/domain/chatUtils.ts";
import { ChatAttachmentItem } from "./ChatAttachmentItem.tsx";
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
  token: string;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  onRequestImportCalendar: (cardKey: string, payload: SharedCalendarMessagePayload) => void;
  onStartSelectionWithMessage: (messageId: number) => void;
  onToggleSelectMessage: (messageId: number) => void;
  onJumpToMessage: (messageId: number) => void;
  onReplyToMessage: (message: CanvasConversationMessage) => void;
  onDownloadAttachment: (attachment: CanvasConversationAttachment) => void;
}

const LONG_PRESS_DURATION_MS = 450;
const LONG_PRESS_MOVE_THRESHOLD_PX = 8;
const SWIPE_REPLY_ACTIVATION_PX = 10;
const SWIPE_REPLY_THRESHOLD_PX = 52;
const SWIPE_REPLY_MAX_OFFSET_PX = 80;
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
  token,
  messagesEndRef,
  scrollContainerRef,
  onRequestImportCalendar,
  onStartSelectionWithMessage,
  onToggleSelectMessage,
  onJumpToMessage,
  onReplyToMessage,
  onDownloadAttachment,
}: MessageListProps) {
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [swipeState, setSwipeState] = useState<{ messageId: number; offsetX: number } | null>(null);
  const [openMenuMessageId, setOpenMenuMessageId] = useState<number | null>(null);
  const [previewImage, setPreviewImage] = useState<{
    src: string;
    alt: string;
    attachment: CanvasConversationAttachment;
  } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const swipeTrackRef = useRef<{
    messageId: number;
    startX: number;
    startY: number;
    active: boolean;
    cancelled: boolean;
  } | null>(null);
  const participantNames = new Map<number, string>(participants.map((p) => [p.id, p.name]));
  const totalMessages = dateGroups.reduce((acc, g) => acc + g.items.length, 0);

  function clearLongPressTimer() {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  }

  function resetSwipe() {
    swipeTrackRef.current = null;
    setSwipeState(null);
  }

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (openMenuMessageId === null) {
      return;
    }
    function handleCloseMenu(event: globalThis.PointerEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-message-menu-root]")) {
        return;
      }
      setOpenMenuMessageId(null);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenMenuMessageId(null);
      }
    }
    document.addEventListener("pointerdown", handleCloseMenu);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleCloseMenu);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenuMessageId]);

  useEffect(() => {
    if (!previewImage) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPreviewImage(null);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [previewImage]);

  function handleBubblePointerDown(event: PointerEvent<HTMLDivElement>, messageId: number) {
    if (selectionMode || event.button > 0) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, audio")) {
      return;
    }
    const isInteractiveTarget = Boolean(target?.closest("button, a"));
    clearLongPressTimer();
    pressOriginRef.current = { x: event.clientX, y: event.clientY };
    swipeTrackRef.current = {
      messageId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      cancelled: false,
    };
    if (!isInteractiveTarget) {
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        pressOriginRef.current = null;
        swipeTrackRef.current = null;
        onStartSelectionWithMessage(messageId);
      }, LONG_PRESS_DURATION_MS);
    }
  }

  function handleBubblePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (pressOriginRef.current && longPressTimerRef.current !== null) {
      const dxAbs = Math.abs(event.clientX - pressOriginRef.current.x);
      const dyAbs = Math.abs(event.clientY - pressOriginRef.current.y);
      if (dxAbs > LONG_PRESS_MOVE_THRESHOLD_PX || dyAbs > LONG_PRESS_MOVE_THRESHOLD_PX) {
        clearLongPressTimer();
      }
    }

    const track = swipeTrackRef.current;
    if (!track || track.cancelled) {
      return;
    }
    const dx = event.clientX - track.startX;
    const dy = event.clientY - track.startY;
    if (!track.active) {
      if (Math.abs(dy) > SWIPE_REPLY_ACTIVATION_PX && Math.abs(dy) >= Math.abs(dx)) {
        track.cancelled = true;
        return;
      }
      if (dx > SWIPE_REPLY_ACTIVATION_PX) {
        track.cancelled = true;
        return;
      }
      if (dx <= -SWIPE_REPLY_ACTIVATION_PX && Math.abs(dx) > Math.abs(dy)) {
        track.active = true;
        try {
          event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
          // Ignore pointer capture errors in synthetic test environments.
        }
      }
    }
    if (track.active) {
      const offsetX = Math.max(-SWIPE_REPLY_MAX_OFFSET_PX, Math.min(0, dx));
      setSwipeState({ messageId: track.messageId, offsetX });
    }
  }

  function handleBubblePointerUp(
    event: PointerEvent<HTMLDivElement>,
    msg: CanvasConversationMessage,
  ) {
    clearLongPressTimer();
    const track = swipeTrackRef.current;
    if (track?.active && track.messageId === msg.id) {
      const finalDx = event.clientX - track.startX;
      if (finalDx <= -SWIPE_REPLY_THRESHOLD_PX) {
        onReplyToMessage(msg);
      }
    }
    resetSwipe();
  }

  function handleBubblePointerCancel() {
    clearLongPressTimer();
    resetSwipe();
  }

  function handleBubblePointerLeave() {
    clearLongPressTimer();
    if (!swipeTrackRef.current?.active) {
      resetSwipe();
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
        className="h-full overflow-x-hidden overflow-y-auto py-3"
        style={{
          backgroundImage:
            "radial-gradient(color-mix(in srgb, var(--brand-primary) 7%, transparent) 1px, transparent 1px)",
          backgroundSize: "18px 18px",
        }}
      >
        {isPending ? (
          <LoadingState compact label="Cargando mensajes..." />
        ) : totalMessages === 0 ? (
          <div className="flex h-full min-h-40 items-center justify-center px-3 sm:px-4">
            <p className="rounded-full border border-[var(--surface-border)]/70 bg-[var(--surface-card)]/90 px-4 py-1.5 text-xs text-[var(--text-secondary)] backdrop-blur-xs">
              {isNewDraftChat
                ? `Envía un mensaje para iniciar la conversación con ${headerTitle}.`
                : "No hay mensajes aún."}
            </p>
          </div>
        ) : (
          <div className="flex w-full min-w-0 flex-col">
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

                  const swipeOffset = swipeState?.messageId === msg.id ? swipeState.offsetX : 0;
                  const isSwiping = swipeOffset < 0;
                  const swipeReady = swipeOffset <= -SWIPE_REPLY_THRESHOLD_PX;
                  const attachments = msg.attachments ?? [];
                  const hasAttachments = attachments.length > 0;
                  const isMenuOpen = openMenuMessageId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      id={`message-${msg.id}`}
                      onPointerDown={(e) => {
                        handleBubblePointerDown(e, msg.id);
                      }}
                      onPointerMove={handleBubblePointerMove}
                      onPointerUp={(e) => {
                        handleBubblePointerUp(e, msg);
                      }}
                      onPointerCancel={handleBubblePointerCancel}
                      onPointerLeave={handleBubblePointerLeave}
                      className={`group relative flex w-full min-w-0 touch-pan-y items-end px-4 py-0.5 transition-all duration-200 ease-out sm:px-5 ${isFirstInGroup ? "mt-2" : "mt-0.5"} ${
                        isSelected ? "bg-[var(--brand-primary-soft)]/55" : ""
                      } ${isHighlighted ? "ring-2 ring-[var(--brand-primary)]/60" : ""} ${
                        selectionMode ? "cursor-pointer select-none" : ""
                      }`}
                    >
                      <div
                        className={`relative mx-auto flex w-full min-w-0 max-w-3xl items-end ${
                          isMine ? "justify-end" : "justify-start"
                        }`}
                      >
                        {isSwiping ? (
                          <span
                            aria-hidden="true"
                            style={{
                              opacity: Math.min(
                                1,
                                Math.abs(swipeOffset) / SWIPE_REPLY_THRESHOLD_PX,
                              ),
                              transform: `scale(${swipeReady ? 1.05 : 0.9})`,
                            }}
                            className={`pointer-events-none absolute right-2 top-1/2 z-0 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full shadow-xs transition-colors ${
                              swipeReady
                                ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                                : "border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)]"
                            }`}
                          >
                            <ArrowBendUpLeft className="h-4 w-4" weight="bold" />
                          </span>
                        ) : null}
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
                          style={
                            isSwiping ? { transform: `translateX(${swipeOffset}px)` } : undefined
                          }
                          className={`relative min-w-0 max-w-[85%] sm:max-w-[75%] ${
                            isSwiping ? "" : "transition-transform duration-150 ease-out"
                          }`}
                        >
                          <div
                            className={`relative min-w-0 space-y-1.5 overflow-hidden break-words px-3.5 py-2 text-sm shadow-xs select-text ${bubbleCorners} ${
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
                                className={`EmbeddedMessage flex w-full min-w-0 flex-col overflow-hidden rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                                  isMine
                                    ? "bg-black/15 text-[var(--brand-primary-fg)] hover:bg-black/25"
                                    : "bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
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
                                        <span className="flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-secondary)]">
                                          <span>
                                            {formatUtcMinus4DateInput(evt.dueAt) || evt.dueAt}
                                          </span>
                                          {evt.courseName ? <span>{evt.courseName}</span> : null}
                                          {typeof evt.weightPercent === "number" ? (
                                            <span className="tabular-nums">
                                              {evt.weightPercent}%
                                            </span>
                                          ) : null}
                                        </span>
                                      </li>
                                    ))}
                                </ul>
                                {sharedCalendar.events.length >
                                MAX_SHARED_CALENDAR_PREVIEW_EVENTS ? (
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

                            {hasAttachments ? (
                              <ul className="space-y-1.5 pt-0.5">
                                {attachments.map((att) => (
                                  <li key={att.id}>
                                    <ChatAttachmentItem
                                      attachment={att}
                                      token={token}
                                      isMine={isMine}
                                      onDownloadAttachment={onDownloadAttachment}
                                      onPreviewImage={(src, alt, attachment) => {
                                        setPreviewImage({ src, alt, attachment });
                                      }}
                                    />
                                  </li>
                                ))}
                              </ul>
                            ) : null}

                            <div className="flex items-center justify-end gap-1.5">
                              {hasAttachments && !selectionMode ? (
                                <div data-message-menu-root className="inline-flex">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenMenuMessageId((prev) =>
                                        prev === msg.id ? null : msg.id,
                                      );
                                    }}
                                    aria-label="Opciones del mensaje"
                                    aria-haspopup="menu"
                                    aria-expanded={isMenuOpen}
                                    title="Opciones del mensaje"
                                    className={`inline-flex h-5 w-5 items-center justify-center rounded-full transition ${
                                      isMine
                                        ? "text-[var(--brand-primary-fg)]/80 hover:bg-black/15 hover:text-[var(--brand-primary-fg)]"
                                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                                    }`}
                                  >
                                    <DotsThree
                                      aria-hidden="true"
                                      className="h-3.5 w-3.5"
                                      weight="bold"
                                    />
                                  </button>
                                </div>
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

                          {isMenuOpen && hasAttachments ? (
                            <div
                              data-message-menu-root
                              role="menu"
                              aria-label="Opciones de descarga"
                              className={`absolute bottom-8 z-30 min-w-40 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-1 text-[var(--text-primary)] shadow-lg ${
                                isMine ? "right-0" : "left-0"
                              }`}
                            >
                              {attachments.map((att) => {
                                const fileName =
                                  att.display_name || att.filename || `Archivo #${att.id}`;
                                return (
                                  <button
                                    key={att.id}
                                    type="button"
                                    role="menuitem"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenMenuMessageId(null);
                                      onDownloadAttachment(att);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition hover:bg-[var(--surface-hover)]"
                                  >
                                    <FileArrowDown
                                      aria-hidden="true"
                                      className="h-4 w-4 shrink-0"
                                    />
                                    <span className="truncate">
                                      {attachments.length === 1
                                        ? "Descargar"
                                        : `Descargar ${fileName}`}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : null}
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

      {previewImage ? (
        <dialog
          open
          aria-modal="true"
          aria-label="Vista previa de imagen"
          className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none flex-col items-center justify-center border-0 bg-black/85 p-4 backdrop-blur-xs"
        >
          <button
            type="button"
            aria-label="Cerrar fondo de vista previa"
            onClick={() => {
              setPreviewImage(null);
            }}
            className="absolute inset-0 z-0 cursor-default bg-transparent"
          />
          <div className="relative z-10 mb-3 flex w-full max-w-4xl items-center justify-between gap-3 text-white">
            <p className="truncate text-sm font-medium">{previewImage.alt}</p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onDownloadAttachment(previewImage.attachment);
                }}
                aria-label="Descargar imagen"
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25"
              >
                <FileArrowDown aria-hidden="true" className="h-4 w-4" />
                <span>Descargar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewImage(null);
                }}
                aria-label="Cerrar vista previa"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-white/25"
              >
                <X aria-hidden="true" className="h-4.5 w-4.5" weight="bold" />
              </button>
            </div>
          </div>
          <img
            src={previewImage.src}
            alt={previewImage.alt}
            className="relative z-10 max-h-[85vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
          />
        </dialog>
      ) : null}
    </div>
  );
}
