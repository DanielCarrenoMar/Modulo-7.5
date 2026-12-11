import {
  formatUtcMinus4DateInput,
  parseSharedCalendarMessage,
  serializeSharedCalendarMessage,
  type CustomCalendarEvent,
  type SharedCalendarMessagePayload,
} from "@modulo7/shared";
import { CalendarPlus, MagnifyingGlass, PaperPlaneTilt } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  createCanvasClient,
  type CanvasConversation,
  type CanvasConversationMessage,
  type CanvasConversationParticipant,
} from "../../lib/canvas/client.ts";
import { profileQueryOptions } from "../../lib/canvas/queries.ts";
import {
  getStoredCustomEvents,
  getStoredPeopleForCourses,
  saveCoursePeople,
} from "../../lib/storage/db.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { saveCustomEventsOptimistically } from "../../lib/sync/offlineSync.ts";
import { toast } from "../../lib/toast/toastStore.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { LoadingState } from "../../ui/LoadingState.tsx";
import { useCalendarEvents } from "../calendar/useCalendarEvents.ts";
import { ChatMessageContent } from "./component/ChatMessageContent.tsx";

function getOtherParticipant(
  conversation: CanvasConversation,
  selfId: number | undefined,
): CanvasConversationParticipant | null {
  const participants = conversation.participants ?? [];
  const other = participants.find((p) => p.id !== selfId);
  return other ?? participants[0] ?? null;
}

function RegisteredInAppBadge() {
  return (
    <span className="shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
      En la app
    </span>
  );
}

function getParticipantInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) {
    return "?";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
}

function formatMessageTime(isoDate: string | null | undefined): string {
  if (!isoDate) {
    return "";
  }
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) {
    return "";
  }
  return (Reflect.construct(Date, [timestamp]) as Date).toLocaleTimeString("es-VE", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatLastConnection(isoDate: string | null | undefined): string {
  if (!isoDate) {
    return "";
  }
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) {
    return "";
  }
  return (Reflect.construct(Date, [timestamp]) as Date).toLocaleString("es-VE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildDeterministicSharedEventId(
  title: string,
  dueAt: string,
  courseId: number | undefined,
): string {
  const raw = `${title.trim().toLowerCase()}|${dueAt}|${courseId ?? 0}`;
  let hash = 5381;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 33) ^ raw.charCodeAt(i);
  }
  return `shared-${(hash >>> 0).toString(36)}`;
}

function stripSharedCalendarBlock(body: string): string {
  const markerIndex = body.indexOf("---M7-CALENDAR-START---");
  if (markerIndex === -1) {
    return body;
  }
  return body.slice(0, markerIndex).trim();
}

function getConversationPreviewText(body: string | null | undefined): string {
  if (!body) {
    return "";
  }
  const parsed = parseSharedCalendarMessage(body);
  if (parsed) {
    return parsed.calendarName ? `Calendario: ${parsed.calendarName}` : "Calendario compartido";
  }
  return stripSharedCalendarBlock(body);
}

function sortMessagesChronologically(
  messages: readonly CanvasConversationMessage[],
): CanvasConversationMessage[] {
  return [...messages].sort((a, b) => {
    const timeA = Date.parse(a.created_at);
    const timeB = Date.parse(b.created_at);
    const validA = Number.isFinite(timeA);
    const validB = Number.isFinite(timeB);
    if (validA && validB && timeA !== timeB) {
      return timeA - timeB;
    }
    return a.id - b.id;
  });
}

function mergeConversationUpdate(
  prev: CanvasConversation | undefined,
  updated: CanvasConversation,
): CanvasConversation {
  if (!prev) {
    return updated;
  }
  const mergedById = new Map<number, CanvasConversationMessage>();
  for (const msg of prev.messages ?? []) {
    mergedById.set(msg.id, msg);
  }
  for (const msg of updated.messages ?? []) {
    mergedById.set(msg.id, msg);
  }
  return {
    ...prev,
    ...updated,
    participants:
      updated.participants && updated.participants.length > 0
        ? updated.participants
        : prev.participants,
    messages: Array.from(mergedById.values()),
  };
}

type ShareScope = "all" | "course" | "selected";

export function ChatPage() {
  const token = usePat() ?? "";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { conversationId: rawConversationId } = useParams();
  const [searchParams] = useSearchParams();
  const isNewDraftChat = rawConversationId === "new";
  const newRecipientId = isNewDraftChat ? searchParams.get("recipientId") : null;
  const newRecipientName = isNewDraftChat ? searchParams.get("name") : null;
  const selectedConversationId =
    rawConversationId && !isNewDraftChat ? Number(rawConversationId) : null;

  const profileQuery = useQuery(profileQueryOptions(token));
  const selfId = profileQuery.data?.id;

  const [searchQuery, setSearchQuery] = useState("");

  const conversationsQuery = useQuery({
    queryKey: ["chat", "conversations", token],
    queryFn: () => createCanvasClient(token).listConversations(),
    enabled: Boolean(token),
  });

  const conversationDetailQuery = useQuery({
    queryKey: ["chat", "conversation", token, selectedConversationId],
    queryFn: () => createCanvasClient(token).getConversation(selectedConversationId!),
    enabled: Boolean(token && selectedConversationId),
  });

  const [composerText, setComposerText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [importedCardKeys, setImportedCardKeys] = useState<Record<string, boolean>>({});
  const [pendingImport, setPendingImport] = useState<{
    cardKey: string;
    payload: SharedCalendarMessagePayload;
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const recipientsQuery = useQuery({
    queryKey: ["chat", "recipients", token, searchQuery],
    queryFn: () => createCanvasClient(token).searchRecipients(searchQuery),
    enabled: Boolean(token && selectedConversationId === null && !isNewDraftChat),
  });

  // Share calendar modal state
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [shareScope, setShareScope] = useState<ShareScope>("all");
  const [shareCourseId, setShareCourseId] = useState<string>("");
  const [selectedEventUids, setSelectedEventUids] = useState<Record<string, boolean>>({});
  const { events: calendarEvents, favoriteCourses } = useCalendarEvents();

  const favoriteCourseIds = favoriteCourses.map((course) => course.id);
  const favoriteCourseIdsKey = favoriteCourseIds.join(",");

  const coursePeopleQuery = useQuery({
    queryKey: ["chat", "course-people", token, favoriteCourseIdsKey],
    enabled: Boolean(
      token && favoriteCourseIds.length > 0 && selectedConversationId === null && !isNewDraftChat,
    ),
    queryFn: async () => {
      const client = createCanvasClient(token);
      const cached = await getStoredPeopleForCourses(favoriteCourseIds);
      const fetched = await Promise.all(
        favoriteCourseIds.map(async (courseId) => {
          try {
            const people = await client.getCoursePeople(courseId);
            await saveCoursePeople(courseId, people);
            return people;
          } catch {
            return [];
          }
        }),
      );
      return [...cached, ...fetched.flat()];
    },
  });

  // Mark conversation read when opened
  useEffect(() => {
    if (!token || !selectedConversationId || !conversationDetailQuery.data) {
      return;
    }
    if (conversationDetailQuery.data.workflow_state === "unread") {
      void createCanvasClient(token)
        .markConversationRead(selectedConversationId)
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: ["chat", "conversations", token] });
        })
        .catch(() => {});
    }
  }, [token, selectedConversationId, conversationDetailQuery.data, queryClient]);

  const activeMessageCount = conversationDetailQuery.data?.messages?.length ?? 0;
  useEffect(() => {
    if (selectedConversationId !== null && activeMessageCount > 0) {
      messagesEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
    }
  }, [selectedConversationId, activeMessageCount]);

  // Deduplicate conversation list by other participant so each person appears once
  const { uniqueConversations, existingParticipantIds } = (() => {
    const list = conversationsQuery.data ?? [];
    const seenParticipant = new Set<number>();
    const result: CanvasConversation[] = [];
    for (const conv of list) {
      const other = getOtherParticipant(conv, selfId);
      if (other) {
        if (seenParticipant.has(other.id)) {
          continue;
        }
        seenParticipant.add(other.id);
      }
      result.push(conv);
    }
    return { uniqueConversations: result, existingParticipantIds: seenParticipant };
  })();

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredConversations = uniqueConversations.filter((conv) => {
    if (!normalizedSearch) {
      return true;
    }
    const other = getOtherParticipant(conv, selfId);
    const displayName = (other?.name ?? conv.subject ?? "").toLowerCase();
    const lastMsg = getConversationPreviewText(conv.last_message).toLowerCase();
    return displayName.includes(normalizedSearch) || lastMsg.includes(normalizedSearch);
  });

  const extraRecipients = (() => {
    const mergedById = new Map<
      string,
      { id: string | number; name: string; full_name?: string; registered_in_app?: boolean }
    >();
    for (const recipient of recipientsQuery.data ?? []) {
      mergedById.set(String(recipient.id), recipient);
    }
    for (const person of coursePeopleQuery.data ?? []) {
      const key = String(person.id);
      if (!mergedById.has(key)) {
        mergedById.set(key, {
          id: person.id,
          name: person.name,
          full_name: person.name,
          registered_in_app: person.registered_in_app,
        });
      }
    }

    return Array.from(mergedById.values())
      .filter((recipient) => {
        const numericId = Number(recipient.id);
        if (selfId !== undefined && numericId === selfId) {
          return false;
        }
        if (Number.isFinite(numericId) && existingParticipantIds.has(numericId)) {
          return false;
        }
        if (!normalizedSearch) {
          return true;
        }
        const label = (recipient.full_name || recipient.name).toLowerCase();
        return label.includes(normalizedSearch);
      })
      .sort((a, b) => (a.full_name || a.name).localeCompare(b.full_name || b.name, "es"));
  })();

  async function handleSendMessage(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = composerText.trim();
    if (!trimmed || !token || isSending) {
      return;
    }
    if (isNewDraftChat && newRecipientId) {
      setIsSending(true);
      try {
        const created = await createCanvasClient(token).createConversation(
          [newRecipientId],
          trimmed,
        );
        setComposerText("");
        await queryClient.invalidateQueries({ queryKey: ["chat", "conversations", token] });
        const firstCreated = created[0];
        if (firstCreated?.id) {
          void navigate(`/chat/${firstCreated.id}`, { replace: true });
        } else {
          void navigate("/chat", { replace: true });
        }
      } finally {
        setIsSending(false);
      }
      return;
    }
    if (!selectedConversationId) {
      return;
    }
    setIsSending(true);
    try {
      const updated = await createCanvasClient(token).addConversationMessage(
        selectedConversationId,
        trimmed,
      );
      queryClient.setQueryData<CanvasConversation>(
        ["chat", "conversation", token, selectedConversationId],
        (prev) => mergeConversationUpdate(prev, updated),
      );
      setComposerText("");
      void queryClient.invalidateQueries({ queryKey: ["chat", "conversations", token] });
    } finally {
      setIsSending(false);
    }
  }

  async function handleImportSharedCalendar(
    cardKey: string,
    payload: SharedCalendarMessagePayload,
  ): Promise<void> {
    const existing = await getStoredCustomEvents();
    const existingIds = new Set(existing.map((e) => e.id));
    const toImport: CustomCalendarEvent[] = payload.events.map((evt) => ({
      id: buildDeterministicSharedEventId(evt.title, evt.dueAt, evt.courseId),
      ...(typeof evt.courseId === "number" ? { courseId: evt.courseId } : {}),
      ...(evt.courseName ? { courseName: evt.courseName } : {}),
      title: evt.title,
      date: formatUtcMinus4DateInput(evt.dueAt) || evt.dueAt,
      weightPercent: evt.weightPercent ?? null,
      ...(evt.description ? { description: evt.description } : {}),
    }));

    const allAlreadyPresent = toImport.every((evt) => existingIds.has(evt.id));
    if (!allAlreadyPresent) {
      await saveCustomEventsOptimistically({
        events: toImport,
        token: token ?? "",
        queryClient,
      });
      toast.info(
        toImport.length === 1
          ? "Evento agregado al calendario."
          : `${toImport.length} eventos agregados al calendario.`,
      );
    } else {
      toast.info("Estos eventos ya estaban en tu calendario.");
    }
    setImportedCardKeys((prev) => ({ ...prev, [cardKey]: true }));
    setPendingImport(null);
  }

  async function handleConfirmShareCalendar(): Promise<void> {
    if (!token || isSending) {
      return;
    }
    let targetEvents = calendarEvents;
    let calendarName = "Mi calendario de Módulo 7.5";

    if (shareScope === "course" && shareCourseId) {
      const courseIdNum = Number(shareCourseId);
      targetEvents = calendarEvents.filter((evt) => evt.courseId === courseIdNum);
      const matchedCourse = favoriteCourses.find((c) => c.id === courseIdNum);
      if (matchedCourse) {
        calendarName = `Calendario de ${matchedCourse.name}`;
      }
    } else if (shareScope === "selected") {
      targetEvents = calendarEvents.filter((evt) => selectedEventUids[evt.uid]);
    }

    const messageBody = serializeSharedCalendarMessage({
      calendarName,
      events: targetEvents.map((evt) => ({
        title: evt.title,
        dueAt: evt.dueAt,
        ...(evt.description ? { description: evt.description } : {}),
        ...(typeof evt.weightPercent === "number" ? { weightPercent: evt.weightPercent } : {}),
        ...(evt.courseId > 0 ? { courseId: evt.courseId } : {}),
        ...(evt.courseName ? { courseName: evt.courseName } : {}),
      })),
    });

    if (isNewDraftChat && newRecipientId) {
      setIsSending(true);
      try {
        const created = await createCanvasClient(token).createConversation(
          [newRecipientId],
          messageBody,
        );
        setIsShareOpen(false);
        await queryClient.invalidateQueries({ queryKey: ["chat", "conversations", token] });
        const firstCreated = created[0];
        if (firstCreated?.id) {
          void navigate(`/chat/${firstCreated.id}`, { replace: true });
        }
      } finally {
        setIsSending(false);
      }
      return;
    }
    if (!selectedConversationId) {
      return;
    }

    setIsSending(true);
    try {
      const updated = await createCanvasClient(token).addConversationMessage(
        selectedConversationId,
        messageBody,
      );
      queryClient.setQueryData<CanvasConversation>(
        ["chat", "conversation", token, selectedConversationId],
        (prev) => mergeConversationUpdate(prev, updated),
      );
      setIsShareOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["chat", "conversations", token] });
    } finally {
      setIsSending(false);
    }
  }

  // Conversation detail view (existing conversation or new draft with a recipient)
  if (selectedConversationId !== null || (isNewDraftChat && newRecipientId)) {
    const conv = selectedConversationId !== null ? conversationDetailQuery.data : undefined;
    const other = conv ? getOtherParticipant(conv, selfId) : null;
    const headerTitle = other?.name ?? conv?.subject ?? newRecipientName ?? "Conversación";
    const messages = sortMessagesChronologically(conv?.messages ?? []);
    const lastOtherMessage = other
      ? [...messages].reverse().find((msg) => msg.author_id === other.id)
      : undefined;
    const lastConnectionAt = lastOtherMessage?.created_at ?? conv?.last_message_at ?? null;
    const lastConnectionLabel = formatLastConnection(lastConnectionAt);

    return (
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary-soft)] text-xs font-bold text-[var(--brand-primary)]">
              {getParticipantInitials(headerTitle)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-bold text-[var(--text-primary)]">
                  {headerTitle}
                </p>
                {other?.registered_in_app ? <RegisteredInAppBadge /> : null}
              </div>
              {lastConnectionLabel ? (
                <p className="truncate text-xs text-[var(--text-secondary)]">
                  Última conexión: {lastConnectionLabel}
                </p>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setShareScope("all");
              setIsShareOpen(true);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)]"
          >
            <CalendarPlus aria-hidden="true" className="h-4 w-4 text-[var(--brand-primary)]" />
            Compartir calendario
          </button>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-[var(--surface-border)]/70 bg-[var(--surface-bg)] p-3">
          {selectedConversationId !== null && conversationDetailQuery.isPending ? (
            <LoadingState compact label="Cargando mensajes..." />
          ) : messages.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">
              {isNewDraftChat
                ? `Envía un mensaje para iniciar la conversación con ${headerTitle}.`
                : "No hay mensajes aún."}
            </p>
          ) : (
            messages.map((msg) => {
              const isMine = selfId !== undefined && msg.author_id === selfId;
              const sharedCalendar = parseSharedCalendarMessage(msg.body);
              const cardKey = `${selectedConversationId}:${msg.id}`;
              const isImported = Boolean(importedCardKeys[cardKey]);

              return (
                <div key={msg.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] space-y-2 rounded-2xl px-3.5 py-2.5 text-sm shadow-xs ${
                      isMine
                        ? "rounded-br-sm bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                        : "rounded-bl-sm border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)]"
                    }`}
                  >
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
                          onClick={() => {
                            setPendingImport({ cardKey, payload: sharedCalendar });
                          }}
                          className="w-full rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
                        >
                          {isImported ? "Agregado al calendario" : "Agregar al calendario"}
                        </button>
                      </div>
                    ) : msg.body ? (
                      <ChatMessageContent text={msg.body} isMine={isMine} />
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
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        <form
          onSubmit={(e) => {
            void handleSendMessage(e);
          }}
          className="flex items-center gap-2 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-2"
        >
          <input
            type="text"
            value={composerText}
            onChange={(e) => {
              setComposerText(e.target.value);
            }}
            placeholder="Escribe un mensaje..."
            className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]"
          />
          <button
            type="submit"
            disabled={isSending || composerText.trim().length === 0}
            aria-label="Enviar"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
          >
            <PaperPlaneTilt aria-hidden="true" className="h-4 w-4" weight="bold" />
            Enviar
          </button>
        </form>

        {pendingImport ? (
          <dialog
            open
            aria-modal="true"
            aria-labelledby="confirm-import-calendar-title"
            className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
          >
            <Card className="w-full max-w-md space-y-4">
              <div className="space-y-1">
                <h2
                  id="confirm-import-calendar-title"
                  className="text-lg font-bold text-[var(--text-primary)]"
                >
                  ¿Agregar eventos al calendario?
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Se agregarán {pendingImport.payload.events.length}{" "}
                  {pendingImport.payload.events.length === 1 ? "evento" : "eventos"} de{" "}
                  <span className="font-semibold text-[var(--text-primary)]">
                    {pendingImport.payload.calendarName || "Calendario compartido"}
                  </span>{" "}
                  a tu calendario.
                </p>
              </div>

              <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-2.5 text-xs">
                {pendingImport.payload.events.map((evt, idx) => (
                  <li key={`${evt.title}-${idx}`} className="flex flex-col">
                    <span className="font-semibold text-[var(--text-primary)]">{evt.title}</span>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {formatUtcMinus4DateInput(evt.dueAt) || evt.dueAt}
                      {evt.courseName ? ` · ${evt.courseName}` : ""}
                      {typeof evt.weightPercent === "number" ? ` · ${evt.weightPercent}%` : ""}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex justify-end gap-2 border-t border-[var(--surface-border)]/70 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setPendingImport(null);
                  }}
                  className="rounded-xl border border-[var(--surface-border)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleImportSharedCalendar(pendingImport.cardKey, pendingImport.payload);
                  }}
                  className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
                >
                  Confirmar y agregar
                </button>
              </div>
            </Card>
          </dialog>
        ) : null}

        {isShareOpen ? (
          <dialog
            open
            aria-modal="true"
            aria-labelledby="share-calendar-dialog-title"
            className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
          >
            <Card className="w-full max-w-md space-y-4">
              <div className="flex items-start justify-between gap-3">
                <h2
                  id="share-calendar-dialog-title"
                  className="text-lg font-bold text-[var(--text-primary)]"
                >
                  Compartir calendario
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setIsShareOpen(false);
                  }}
                  className="rounded-lg border border-[var(--surface-border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]"
                >
                  Cerrar
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                  <input
                    type="radio"
                    name="shareScope"
                    checked={shareScope === "all"}
                    onChange={() => {
                      setShareScope("all");
                    }}
                  />
                  Todo el calendario ({calendarEvents.length})
                </label>

                <label className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                  <input
                    type="radio"
                    name="shareScope"
                    checked={shareScope === "course"}
                    onChange={() => {
                      setShareScope("course");
                      if (!shareCourseId && favoriteCourses[0]) {
                        setShareCourseId(String(favoriteCourses[0].id));
                      }
                    }}
                  />
                  Por curso
                </label>

                {shareScope === "course" ? (
                  <select
                    value={shareCourseId}
                    onChange={(e) => {
                      setShareCourseId(e.target.value);
                    }}
                    className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  >
                    {favoriteCourses.map((course) => (
                      <option key={course.id} value={String(course.id)}>
                        {course.name}
                      </option>
                    ))}
                  </select>
                ) : null}

                <label className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                  <input
                    type="radio"
                    name="shareScope"
                    checked={shareScope === "selected"}
                    onChange={() => {
                      setShareScope("selected");
                    }}
                  />
                  Selección puntual
                </label>

                {shareScope === "selected" ? (
                  <ul className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-[var(--surface-border)] p-2">
                    {calendarEvents.map((evt) => (
                      <li key={evt.uid}>
                        <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedEventUids[evt.uid])}
                            onChange={(e) => {
                              setSelectedEventUids((prev) => ({
                                ...prev,
                                [evt.uid]: e.target.checked,
                              }));
                            }}
                          />
                          <span className="truncate">{evt.title}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <div className="flex justify-end gap-2 border-t border-[var(--surface-border)]/70 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setIsShareOpen(false);
                  }}
                  className="rounded-xl border border-[var(--surface-border)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => {
                    void handleConfirmShareCalendar();
                  }}
                  className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
                >
                  Enviar calendario
                </button>
              </div>
            </Card>
          </dialog>
        ) : null}
      </section>
    );
  }

  // Conversation + contacts list view
  const isLoadingList = conversationsQuery.isPending && recipientsQuery.isPending;
  const hasVisibleEntries = filteredConversations.length > 0 || extraRecipients.length > 0;

  return (
    <section className="space-y-4">
      <div className="relative">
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
            setSearchQuery(e.target.value);
          }}
          placeholder="Buscar personas o chats..."
          className="w-full rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] py-2.5 pr-3.5 pl-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--brand-primary)] focus:outline-none"
        />
      </div>

      {isLoadingList ? (
        <LoadingState label="Cargando conversaciones..." />
      ) : !hasVisibleEntries ? (
        <EmptyState
          title="Sin resultados"
          description={
            normalizedSearch
              ? "No se encontraron personas ni conversaciones con ese nombre."
              : "No hay conversaciones ni contactos disponibles."
          }
        />
      ) : (
        <ul className="divide-y divide-[var(--surface-border)]/70 overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)]">
          {filteredConversations.map((conv) => {
            const other = getOtherParticipant(conv, selfId);
            const displayName = other?.name ?? conv.subject ?? "Conversación";
            const isUnread = conv.workflow_state === "unread";
            const previewText = getConversationPreviewText(conv.last_message);

            return (
              <li key={`conv-${conv.id}`}>
                <button
                  type="button"
                  onClick={() => {
                    void navigate(`/chat/${conv.id}`);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-[var(--surface-elevated)]"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary-soft)] text-xs font-bold text-[var(--brand-primary)]">
                    {getParticipantInitials(displayName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {displayName}
                        </p>
                        {other?.registered_in_app ? <RegisteredInAppBadge /> : null}
                      </div>
                      <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                        {formatMessageTime(conv.last_message_at)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs text-[var(--text-secondary)]">
                        {previewText || "Sin mensajes"}
                      </p>
                      {isUnread ? (
                        <span
                          aria-label="No leído"
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--brand-primary)]"
                        />
                      ) : null}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}

          {extraRecipients.map((recipient) => {
            const displayName = recipient.full_name || recipient.name;
            return (
              <li key={`user-${String(recipient.id)}`}>
                <button
                  type="button"
                  onClick={() => {
                    void navigate(
                      `/chat/new?recipientId=${encodeURIComponent(String(recipient.id))}&name=${encodeURIComponent(displayName)}`,
                    );
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-[var(--surface-elevated)]"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-xs font-bold text-[var(--text-secondary)]">
                    {getParticipantInitials(displayName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {displayName}
                      </p>
                      {recipient.registered_in_app ? <RegisteredInAppBadge /> : null}
                    </div>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      Iniciar conversación
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
