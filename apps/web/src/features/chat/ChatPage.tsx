import {
  formatUtcMinus4DateInput,
  isActiveCustomEvent,
  serializeReplyMessage,
  serializeSharedCalendarMessage,
  type SharedCalendarMessagePayload,
} from "@modulo7/shared";
import { ChatTeardropDots } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  createCanvasRepository,
  type CanvasConversationAttachment,
  type CanvasConversationMessage,
} from "../../lib/canvas/canvasRepository.ts";
import { localCalendarRepository } from "../../lib/sync/localCalendarRepository.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import {
  applyCustomCalendarEventEdits,
  type CustomCalendarEventDraft,
} from "../../lib/sync/calendarEventEditor.ts";
import {
  invalidateChatConversations,
  useChatConversations,
} from "../../lib/domain/chatSharedService.ts";
import {
  updateConversationDetailCache,
  useChatCoursePeople,
  useChatRecipients,
  useConversationDetail,
  useUserProfile,
} from "./chatService.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { Card } from "../../component/Card.tsx";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { useCalendarEvents } from "../calendar/useCalendarEvents.ts";
import {
  deduplicateConversations,
  filterChatMessages,
  formatLastConnection,
  getCleanMessageText,
  formatFirstAndLastName,
  getConversationDisplayTitle,
  getConversationPreviewText,
  getConversationShortDisplayTitle,
  getOtherParticipant,
  groupMessagesForDisplay,
  isGroupConversation,
  mergeConversationUpdate,
  sortMessagesChronologically,
} from "../../lib/domain/chatUtils.ts";
import {
  ChatComposer,
  type PendingAttachmentItem,
  type ReplyDraft,
} from "./component/ChatComposer.tsx";
import { ChatHeader } from "./component/ChatHeader.tsx";
import { ChatInfoPanel } from "./component/ChatInfoPanel.tsx";
import { ChatListSidebar, type ExtraChatRecipient } from "./component/ChatListSidebar.tsx";
import { ForwardMessageModal } from "./component/ForwardMessageModal.tsx";
import { MessageList } from "./component/MessageList.tsx";
import { MiddleSearchBar } from "./component/MiddleSearchBar.tsx";
// import { NewGroupModal } from "./component/NewGroupModal.tsx";
import { useIsDesktopChat } from "./useIsDesktopChat.ts";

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

type ShareScope = "all" | "course" | "selected";

export function ChatPage() {
  const token = usePat() ?? "";
  const navigate = useNavigate();
  const isDesktop = useIsDesktopChat();
  const { conversationId: rawConversationId } = useParams();
  const [searchParams] = useSearchParams();
  const isNewDraftChat = rawConversationId === "new";
  const newRecipientId = isNewDraftChat ? searchParams.get("recipientId") : null;
  const newRecipientName = isNewDraftChat ? searchParams.get("name") : null;
  const selectedConversationId =
    rawConversationId && !isNewDraftChat ? Number(rawConversationId) : null;
  const hasActiveConversation =
    selectedConversationId !== null || (isNewDraftChat && Boolean(newRecipientId));

  const profileQuery = useUserProfile(token);
  const selfId = profileQuery.data?.id;

  const [searchQuery, setSearchQuery] = useState("");
  const [composerText, setComposerText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isMarkingAllRead, setIsMarkingAllRead] = useState(false);
  const [replyDraft, setReplyDraft] = useState<ReplyDraft | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachmentItem[]>([]);
  const activePreviewUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const currentUrls = new Set(
      pendingAttachments
        .map((item) => item.previewUrl)
        .filter((url): url is string => Boolean(url)),
    );
    if (typeof URL.revokeObjectURL === "function") {
      for (const prevUrl of activePreviewUrlsRef.current) {
        if (!currentUrls.has(prevUrl)) {
          URL.revokeObjectURL(prevUrl);
        }
      }
    }
    activePreviewUrlsRef.current = currentUrls;
  }, [pendingAttachments]);

  useEffect(() => {
    return () => {
      if (typeof URL.revokeObjectURL !== "function") {
        return;
      }
      for (const url of activePreviewUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      activePreviewUrlsRef.current.clear();
    };
  }, []);

  // In-chat search, info panel, selection, modals
  const [isChatSearchOpen, setIsChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [chatSearchAuthorId, setChatSearchAuthorId] = useState<number | null>(null);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [highlightedMessageId, setHighlightedMessageId] = useState<number | null>(null);

  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<number>>(() => new Set());
  const [forwardMessages, setForwardMessages] = useState<CanvasConversationMessage[] | null>(null);
  const [isNewGroupOpen, setIsNewGroupOpen] = useState(false);

  const [importedCardKeys, setImportedCardKeys] = useState<Record<string, boolean>>({});
  const [pendingImport, setPendingImport] = useState<{
    cardKey: string;
    payload: SharedCalendarMessagePayload;
  } | null>(null);

  // Share calendar modal state
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [shareScope, setShareScope] = useState<ShareScope>("all");
  const [shareCourseId, setShareCourseId] = useState<string>("");
  const [selectedEventUids, setSelectedEventUids] = useState<Record<string, boolean>>({});

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const { events: calendarEvents, favoriteCourses } = useCalendarEvents();
  const favoriteCourseIds = favoriteCourses.map((course) => course.id);

  const conversationsQuery = useChatConversations(token);

  const conversationDetailQuery = useConversationDetail(token, selectedConversationId);

  const shouldLoadDirectory = isDesktop || !hasActiveConversation || isNewGroupOpen || isInfoOpen;

  const recipientsQuery = useChatRecipients(token, searchQuery, shouldLoadDirectory);

  const coursePeopleQuery = useChatCoursePeople(token, favoriteCourseIds, shouldLoadDirectory);

  // Reset transient per-conversation UI when switching chats without effect cascades
  const [trackedConversationKey, setTrackedConversationKey] = useState(rawConversationId);
  if (trackedConversationKey !== rawConversationId) {
    setTrackedConversationKey(rawConversationId);
    setReplyDraft(null);
    setPendingAttachments([]);
    setIsChatSearchOpen(false);
    setChatSearchQuery("");
    setChatSearchAuthorId(null);
    setActiveMatchIndex(0);
    setSelectionMode(false);
    setSelectedMessageIds(new Set());
  }

  // Mark conversation read when opened
  useEffect(() => {
    if (!token || !selectedConversationId || !conversationDetailQuery.data) {
      return;
    }
    if (conversationDetailQuery.data.workflow_state === "unread") {
      void createCanvasRepository(token)
        .markConversationRead(selectedConversationId)
        .then(() => {
          void invalidateChatConversations(token);
        })
        .catch(() => {});
    }
  }, [token, selectedConversationId, conversationDetailQuery.data]);

  const activeMessageCount = conversationDetailQuery.data?.messages?.length ?? 0;
  useEffect(() => {
    if (selectedConversationId !== null && activeMessageCount > 0) {
      messagesEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
    }
  }, [selectedConversationId, activeMessageCount]);

  const { uniqueConversations, existingParticipantIds } = deduplicateConversations(
    conversationsQuery.data ?? [],
    selfId,
  );
  const unreadCount = uniqueConversations.filter((c) => c.workflow_state === "unread").length;

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredConversations = uniqueConversations.filter((conv) => {
    if (!normalizedSearch) {
      return true;
    }
    const displayName = getConversationDisplayTitle(conv, selfId).toLowerCase();
    const lastMsg = getConversationPreviewText(conv.last_message).toLowerCase();
    return displayName.includes(normalizedSearch) || lastMsg.includes(normalizedSearch);
  });

  const allContacts: ExtraChatRecipient[] = (() => {
    const mergedById = new Map<string, ExtraChatRecipient>();
    for (const recipient of recipientsQuery.data ?? []) {
      mergedById.set(String(recipient.id), recipient);
    }
    for (const person of coursePeopleQuery.data ?? []) {
      const key = String(person.id);
      const existing = mergedById.get(key);
      if (!existing) {
        mergedById.set(key, {
          id: person.id,
          name: person.name,
          full_name: person.name,
          avatar_url: person.avatar_url,
          registered_in_app: person.registered_in_app,
        });
      } else {
        const nextAvatarUrl = existing.avatar_url || person.avatar_url;
        const nextRegisteredInApp =
          Boolean(existing.registered_in_app) || Boolean(person.registered_in_app);
        if (
          nextAvatarUrl !== existing.avatar_url ||
          nextRegisteredInApp !== Boolean(existing.registered_in_app)
        ) {
          mergedById.set(key, {
            ...existing,
            avatar_url: nextAvatarUrl,
            registered_in_app: nextRegisteredInApp,
          });
        }
      }
    }
    return Array.from(mergedById.values())
      .filter((recipient) => {
        const numericId = Number(recipient.id);
        return selfId === undefined || numericId !== selfId;
      })
      .sort((a, b) => (a.full_name || a.name).localeCompare(b.full_name || b.name, "es"));
  })();

  const avatarUrlById = new Map<number, string>();
  for (const contact of allContacts) {
    const numericId = Number(contact.id);
    if (Number.isFinite(numericId) && contact.avatar_url) {
      avatarUrlById.set(numericId, contact.avatar_url);
    }
  }
  for (const conv of conversationsQuery.data ?? []) {
    for (const participant of conv.participants ?? []) {
      if (participant.avatar_url && !avatarUrlById.has(participant.id)) {
        avatarUrlById.set(participant.id, participant.avatar_url);
      }
    }
  }

  function enrichParticipantsWithAvatar<T extends { id: number; avatar_url?: string | null }>(
    list: readonly T[],
  ): T[] {
    return list.map((participant) => {
      if (participant.avatar_url) {
        return participant;
      }
      const fallbackUrl = avatarUrlById.get(participant.id);
      return fallbackUrl ? { ...participant, avatar_url: fallbackUrl } : participant;
    });
  }

  const enrichedFilteredConversations = filteredConversations.map((conv) =>
    conv.participants
      ? { ...conv, participants: enrichParticipantsWithAvatar(conv.participants) }
      : conv,
  );

  const extraRecipients = allContacts.filter((recipient) => {
    const numericId = Number(recipient.id);
    if (Number.isFinite(numericId) && existingParticipantIds.has(numericId)) {
      return false;
    }
    if (!normalizedSearch) {
      return true;
    }
    const label = (recipient.full_name || recipient.name).toLowerCase();
    return label.includes(normalizedSearch);
  });

  const activeConversation =
    selectedConversationId !== null ? conversationDetailQuery.data : undefined;
  const resolvedConversation =
    activeConversation ??
    (selectedConversationId !== null
      ? uniqueConversations.find((c) => c.id === selectedConversationId)
      : undefined);
  const activeOther = activeConversation ? getOtherParticipant(activeConversation, selfId) : null;
  const activeIsGroup = activeConversation ? isGroupConversation(activeConversation) : false;
  const headerTitle = activeConversation
    ? getConversationDisplayTitle(activeConversation, selfId)
    : (newRecipientName ?? "Conversación");
  const topHeaderTitle = resolvedConversation
    ? getConversationShortDisplayTitle(resolvedConversation, selfId)
    : newRecipientName
      ? formatFirstAndLastName(newRecipientName) || newRecipientName
      : "Conversación";
  const sortedMessages = sortMessagesChronologically(activeConversation?.messages ?? []);
  const dateGroups = groupMessagesForDisplay(sortedMessages);
  const lastOtherMessage = activeOther
    ? [...sortedMessages].reverse().find((msg) => msg.author_id === activeOther.id)
    : undefined;
  const lastConnectionAt =
    lastOtherMessage?.created_at ?? activeConversation?.last_message_at ?? null;
  const lastConnectionLabel = formatLastConnection(lastConnectionAt);
  const headerSubtitle = lastConnectionLabel ? `Última conexión: ${lastConnectionLabel}` : "";

  const isConversationSubmodule = Boolean(rawConversationId);

  const searchMatches = isChatSearchOpen
    ? filterChatMessages(sortedMessages, {
        query: chatSearchQuery,
        authorId: chatSearchAuthorId,
      })
    : [];
  const boundedMatchIndex =
    searchMatches.length > 0 ? Math.min(activeMatchIndex, searchMatches.length - 1) : 0;
  const activeSearchMatchId =
    isChatSearchOpen && (chatSearchQuery.trim() !== "" || chatSearchAuthorId !== null)
      ? (searchMatches[boundedMatchIndex]?.id ?? null)
      : null;

  function jumpToMessage(messageId: number) {
    setHighlightedMessageId(messageId);
    const el = document.getElementById(`message-${messageId}`);
    el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    window.setTimeout(() => {
      setHighlightedMessageId((curr) => (curr === messageId ? null : curr));
    }, 1800);
  }

  function jumpToDate(dayKey: string) {
    const el = document.getElementById(`chat-date-${dayKey}`);
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  async function handleSelectFiles(files: FileList | File[]): Promise<void> {
    if (!token) {
      return;
    }
    const client = createCanvasRepository(token);
    for (const file of Array.from(files)) {
      const localId = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const previewUrl =
        file.type.startsWith("image/") && typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(file)
          : undefined;
      setPendingAttachments((prev) => [
        ...prev,
        {
          localId,
          name: file.name,
          size: file.size,
          status: "uploading",
          ...(previewUrl ? { previewUrl } : {}),
        },
      ]);
      try {
        const pre = await client.preRegisterConversationFileUpload({
          name: file.name,
          size: file.size,
          contentType: file.type || "application/octet-stream",
        });
        const uploaded = await client.uploadFileToStorage(
          pre.upload_url,
          pre.upload_params,
          file,
          pre.file_param || "file",
        );
        setPendingAttachments((prev) =>
          prev.map((item) =>
            item.localId === localId ? { ...item, status: "ready", fileId: uploaded.id } : item,
          ),
        );
      } catch {
        setPendingAttachments((prev) =>
          prev.map((item) => (item.localId === localId ? { ...item, status: "error" } : item)),
        );
        toast.error(`No se pudo subir "${file.name}".`);
      }
    }
  }

  async function handleSendMessage(event?: FormEvent<HTMLFormElement>): Promise<void> {
    event?.preventDefault();
    const readyAttachmentIds = pendingAttachments
      .filter((a) => a.status === "ready" && typeof a.fileId === "number")
      .map((a) => a.fileId!);
    const rawTrimmed = composerText.trim();
    if ((!rawTrimmed && readyAttachmentIds.length === 0) || !token || isSending) {
      return;
    }

    const bodyToSend = replyDraft
      ? serializeReplyMessage(replyDraft, rawTrimmed || "Adjunto")
      : rawTrimmed || "Adjunto";

    if (isNewDraftChat && newRecipientId) {
      setIsSending(true);
      try {
        const created = await createCanvasRepository(token).createConversation(
          [newRecipientId],
          bodyToSend,
          undefined,
          readyAttachmentIds.length > 0 ? readyAttachmentIds : undefined,
        );
        setComposerText("");
        setReplyDraft(null);
        setPendingAttachments([]);
        await invalidateChatConversations(token);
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
      const updated = await createCanvasRepository(token).addConversationMessage(
        selectedConversationId,
        bodyToSend,
        readyAttachmentIds.length > 0 ? readyAttachmentIds : undefined,
      );
      updateConversationDetailCache(token, selectedConversationId, (prev) =>
        mergeConversationUpdate(prev, updated),
      );
      setComposerText("");
      setReplyDraft(null);
      setPendingAttachments([]);
      void invalidateChatConversations(token);
    } finally {
      setIsSending(false);
    }
  }

  async function handleMarkAllRead(): Promise<void> {
    if (!token || isMarkingAllRead) {
      return;
    }
    const unread = uniqueConversations.filter((c) => c.workflow_state === "unread");
    if (unread.length === 0) {
      return;
    }
    setIsMarkingAllRead(true);
    try {
      const client = createCanvasRepository(token);
      await Promise.all(unread.map((c) => client.markConversationRead(c.id).catch(() => null)));
      await invalidateChatConversations(token);
      toast.info("Todos los chats marcados como leídos.");
    } finally {
      setIsMarkingAllRead(false);
    }
  }

  async function handleImportSharedCalendar(
    cardKey: string,
    payload: SharedCalendarMessagePayload,
  ): Promise<void> {
    const snapshot = await localCalendarRepository.getSnapshot();
    const existing = snapshot.customEvents.filter(isActiveCustomEvent);
    const existingIds = new Set(existing.map((e) => e.id));
    const toImport: CustomCalendarEventDraft[] = payload.events.map((evt) => ({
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
      await applyCustomCalendarEventEdits({
        events: toImport,
        existingEvents: snapshot.customEvents,
        token: token ?? "",
        currentCourses: favoriteCourses,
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
        const created = await createCanvasRepository(token).createConversation(
          [newRecipientId],
          messageBody,
        );
        setIsShareOpen(false);
        await invalidateChatConversations(token);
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
      const updated = await createCanvasRepository(token).addConversationMessage(
        selectedConversationId,
        messageBody,
      );
      updateConversationDetailCache(token, selectedConversationId, (prev) =>
        mergeConversationUpdate(prev, updated),
      );
      setIsShareOpen(false);
      void invalidateChatConversations(token);
    } finally {
      setIsSending(false);
    }
  }

  function handleCopyMessages(messagesToCopy: readonly CanvasConversationMessage[]) {
    const joined = messagesToCopy
      .map((m) => getCleanMessageText(m.body))
      .filter(Boolean)
      .join("\n\n");
    if (!joined) {
      return;
    }
    void navigator.clipboard?.writeText(joined).catch(() => {});
    toast.info(messagesToCopy.length === 1 ? "Mensaje copiado." : "Mensajes copiados.");
    setSelectionMode(false);
    setSelectedMessageIds(new Set());
  }

  async function handleForwardToTarget(target: { conversationId?: number; recipientId?: string }) {
    if (!token || !forwardMessages || forwardMessages.length === 0 || isSending) {
      return;
    }
    const payloadBody = forwardMessages
      .map((m) => m.body)
      .filter(Boolean)
      .join("\n\n");
    if (!payloadBody) {
      return;
    }
    setIsSending(true);
    try {
      const client = createCanvasRepository(token);
      if (target.conversationId) {
        await client.addConversationMessage(target.conversationId, payloadBody);
      } else if (target.recipientId) {
        await client.createConversation([target.recipientId], payloadBody);
      }
      await invalidateChatConversations(token);
      toast.info("Mensaje reenviado.");
      setForwardMessages(null);
      setSelectionMode(false);
      setSelectedMessageIds(new Set());
    } finally {
      setIsSending(false);
    }
  }

  async function _handleCreateGroupConversation(input: {
    recipientIds: string[];
    subject?: string;
    body: string;
  }) {
    if (!token || isSending) {
      return;
    }
    setIsSending(true);
    try {
      const created = await createCanvasRepository(token).createConversation(
        input.recipientIds,
        input.body,
        input.subject,
      );
      setIsNewGroupOpen(false);
      await invalidateChatConversations(token);
      const first = created[0];
      if (first?.id) {
        void navigate(`/chat/${first.id}`);
      }
    } finally {
      setIsSending(false);
    }
  }

  function startReplyToMessage(msg: CanvasConversationMessage) {
    const authorName =
      participants.find((p) => p.id === msg.author_id)?.name ??
      (selfId !== undefined && msg.author_id === selfId ? "Tú" : headerTitle);
    setReplyDraft({
      messageId: msg.id,
      authorName,
      preview:
        getConversationPreviewText(msg.body) ||
        (msg.attachments && msg.attachments.length > 0 ? "Adjunto" : "Mensaje"),
    });
  }

  async function handleDownloadAttachment(attachment: CanvasConversationAttachment) {
    if (!token) {
      return;
    }
    try {
      const { blob } = await createCanvasRepository(token).downloadFile(attachment.url);
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = attachment.display_name || attachment.filename || `archivo-${attachment.id}`;
      a.click();
      URL.revokeObjectURL(objectUrl);
    } catch {
      toast.error("No se pudo descargar el archivo.");
    }
  }

  const isLoadingList = conversationsQuery.isPending && recipientsQuery.isPending;

  const sidebarNode = (
    <ChatListSidebar
      searchQuery={searchQuery}
      onSearchQueryChange={setSearchQuery}
      conversations={enrichedFilteredConversations}
      extraRecipients={extraRecipients}
      selectedConversationId={selectedConversationId}
      selfId={selfId}
      isLoading={isLoadingList}
      unreadCount={unreadCount}
      isMarkingAllRead={isMarkingAllRead}
      onMarkAllRead={() => {
        void handleMarkAllRead();
      }}
      onOpenNewGroup={() => {
        setIsNewGroupOpen(true);
      }}
      onSelectConversation={(id) => {
        void navigate(`/chat/${id}`);
      }}
      onSelectRecipient={(recipient) => {
        const displayName = recipient.full_name || recipient.name;
        void navigate(
          `/chat/new?recipientId=${encodeURIComponent(String(recipient.id))}&name=${encodeURIComponent(displayName)}`,
        );
      }}
    />
  );

  const selectedMessagesList = sortedMessages.filter((m) => selectedMessageIds.has(m.id));
  const rawParticipants = activeConversation?.participants ?? [];
  const participants =
    rawParticipants.length > 0
      ? enrichParticipantsWithAvatar(rawParticipants)
      : isNewDraftChat && newRecipientId
        ? [
            {
              id: Number(newRecipientId),
              name: headerTitle,
              avatar_url: avatarUrlById.get(Number(newRecipientId)) ?? null,
            },
          ]
        : [];
  const availableDates = dateGroups.map((g) => ({ dayKey: g.dayKey, label: g.label }));

  const middleColumnNode = hasActiveConversation ? (
    <div id="MiddleColumn" className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <ChatHeader
        subtitle={headerSubtitle}
        isGroup={activeIsGroup}
        participantCount={participants.length}
        isRegisteredInApp={Boolean(activeOther?.registered_in_app)}
        isSearchOpen={isChatSearchOpen}
        isInfoOpen={isInfoOpen}
        selectedCount={selectedMessageIds.size}
        onToggleSearch={() => {
          setIsChatSearchOpen((prev) => !prev);
          setActiveMatchIndex(0);
        }}
        onToggleInfo={() => {
          setIsInfoOpen((prev) => !prev);
        }}
        onReplySelected={() => {
          const msg = selectedMessagesList[0];
          if (!msg) return;
          startReplyToMessage(msg);
          setSelectionMode(false);
          setSelectedMessageIds(new Set());
        }}
        onCopySelected={() => {
          handleCopyMessages(selectedMessagesList);
        }}
        onForwardSelected={() => {
          setForwardMessages(selectedMessagesList);
        }}
        onCancelSelection={() => {
          setSelectionMode(false);
          setSelectedMessageIds(new Set());
        }}
      />

      {isChatSearchOpen ? (
        <MiddleSearchBar
          query={chatSearchQuery}
          onQueryChange={(value) => {
            setChatSearchQuery(value);
            setActiveMatchIndex(0);
          }}
          authorId={chatSearchAuthorId}
          onAuthorIdChange={(author) => {
            setChatSearchAuthorId(author);
            setActiveMatchIndex(0);
          }}
          participants={participants}
          selfId={selfId}
          availableDates={availableDates}
          onJumpToDate={jumpToDate}
          matchCount={searchMatches.length}
          activeMatchIndex={boundedMatchIndex}
          onPrevMatch={() => {
            if (searchMatches.length === 0) return;
            const nextIdx = (boundedMatchIndex - 1 + searchMatches.length) % searchMatches.length;
            setActiveMatchIndex(nextIdx);
            const target = searchMatches[nextIdx];
            if (target) jumpToMessage(target.id);
          }}
          onNextMatch={() => {
            if (searchMatches.length === 0) return;
            const nextIdx = (boundedMatchIndex + 1) % searchMatches.length;
            setActiveMatchIndex(nextIdx);
            const target = searchMatches[nextIdx];
            if (target) jumpToMessage(target.id);
          }}
          onClose={() => {
            setIsChatSearchOpen(false);
            setChatSearchQuery("");
            setChatSearchAuthorId(null);
          }}
        />
      ) : null}

      <MessageList
        dateGroups={dateGroups}
        isPending={selectedConversationId !== null && conversationDetailQuery.isPending}
        isNewDraftChat={isNewDraftChat}
        isGroup={activeIsGroup}
        headerTitle={headerTitle}
        selfId={selfId}
        participants={participants}
        selectedConversationId={selectedConversationId}
        importedCardKeys={importedCardKeys}
        selectedMessageIds={selectedMessageIds}
        selectionMode={selectionMode}
        highlightedMessageId={highlightedMessageId}
        activeSearchMatchId={activeSearchMatchId}
        token={token}
        messagesEndRef={messagesEndRef}
        scrollContainerRef={scrollContainerRef}
        onRequestImportCalendar={(cardKey, payload) => {
          setPendingImport({ cardKey, payload });
        }}
        onStartSelectionWithMessage={(msgId) => {
          setSelectionMode(true);
          setSelectedMessageIds(new Set([msgId]));
        }}
        onToggleSelectMessage={(msgId) => {
          setSelectedMessageIds((prev) => {
            const next = new Set(prev);
            if (next.has(msgId)) {
              next.delete(msgId);
            } else {
              next.add(msgId);
            }
            if (next.size === 0) {
              setSelectionMode(false);
            }
            return next;
          });
        }}
        onJumpToMessage={jumpToMessage}
        onReplyToMessage={startReplyToMessage}
        onDownloadAttachment={(att) => {
          void handleDownloadAttachment(att);
        }}
      />

      <ChatComposer
        text={composerText}
        onTextChange={setComposerText}
        isSending={isSending}
        replyDraft={replyDraft}
        onClearReply={() => {
          setReplyDraft(null);
        }}
        pendingAttachments={pendingAttachments}
        onRemoveAttachment={(localId) => {
          setPendingAttachments((prev) => prev.filter((item) => item.localId !== localId));
        }}
        onSelectFiles={(files) => {
          void handleSelectFiles(files);
        }}
        onOpenShareCalendar={() => {
          setShareScope("all");
          setIsShareOpen(true);
        }}
        onSubmit={(e) => {
          void handleSendMessage(e);
        }}
      />
    </div>
  ) : (
    <div
      id="MiddleColumn"
      className="flex h-full min-h-0 flex-1 flex-col items-center justify-center bg-[var(--surface-bg)] p-6 text-center"
    >
      <div className="max-w-xs space-y-2 rounded-2xl border border-[var(--surface-border)]/70 bg-[var(--surface-card)]/90 px-6 py-5 shadow-xs">
        <ChatTeardropDots
          aria-hidden="true"
          className="mx-auto h-10 w-10 text-[var(--brand-primary)]"
          weight="duotone"
        />
        <p className="text-sm font-bold text-[var(--text-primary)]">Selecciona un chat</p>
        <p className="text-xs text-[var(--text-secondary)]">
          Elige una conversación de la izquierda o inicia un mensaje nuevo.
        </p>
      </div>
    </div>
  );

  return (
    <PageLayout
      title={isConversationSubmodule ? (hasActiveConversation ? topHeaderTitle : "Conversación") : "Chat"}
      isSubmodule={isConversationSubmodule}
      backTo="/chat"
      hideBottomNav={isConversationSubmodule}
      fullHeight
    >
      <section className="flex h-full min-h-0 w-full min-w-0 overflow-hidden border-t border-[var(--surface-border)]/70 bg-[var(--surface-card)]">
      {isDesktop ? (
        <>
          <div className="w-72 shrink-0 border-r border-[var(--surface-border)]/70 xl:w-88 2xl:w-96">
            {sidebarNode}
          </div>
          {middleColumnNode}
          {isInfoOpen && hasActiveConversation ? (
            <ChatInfoPanel
              title={headerTitle}
              subtitle={headerSubtitle}
              isGroup={activeIsGroup}
              participants={participants}
              selfId={selfId}
              messages={sortedMessages}
              selectedConversationId={selectedConversationId}
              onImportCalendar={(cardKey, payload) => {
                setPendingImport({ cardKey, payload });
              }}
              onDownloadAttachment={(att) => {
                void handleDownloadAttachment(att);
              }}
              onClose={() => {
                setIsInfoOpen(false);
              }}
            />
          ) : null}
        </>
      ) : hasActiveConversation ? (
        isInfoOpen ? (
          <ChatInfoPanel
            title={headerTitle}
            subtitle={headerSubtitle}
            isGroup={activeIsGroup}
            participants={participants}
            selfId={selfId}
            messages={sortedMessages}
            selectedConversationId={selectedConversationId}
            onImportCalendar={(cardKey, payload) => {
              setPendingImport({ cardKey, payload });
            }}
            onDownloadAttachment={(att) => {
              void handleDownloadAttachment(att);
            }}
            onClose={() => {
              setIsInfoOpen(false);
            }}
          />
        ) : (
          middleColumnNode
        )
      ) : (
        sidebarNode
      )}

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
                  <span className="flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-secondary)]">
                    <span>{formatUtcMinus4DateInput(evt.dueAt) || evt.dueAt}</span>
                    {evt.courseName ? <span>{evt.courseName}</span> : null}
                    {typeof evt.weightPercent === "number" ? (
                      <span className="tabular-nums">{evt.weightPercent}%</span>
                    ) : null}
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

      {forwardMessages ? (
        <ForwardMessageModal
          messageCount={forwardMessages.length}
          conversations={uniqueConversations}
          extraRecipients={extraRecipients}
          selfId={selfId}
          isSending={isSending}
          onForwardToConversation={(convId) => {
            void handleForwardToTarget({ conversationId: convId });
          }}
          onForwardToRecipient={(recipientId) => {
            void handleForwardToTarget({ recipientId });
          }}
          onClose={() => {
            setForwardMessages(null);
          }}
        />
      ) : null}

      {/* Modal de crear grupos (deshabilitado por ahora)
      {isNewGroupOpen ? (
        <NewGroupModal
          contacts={allContacts}
          isSending={isSending}
          onCreateConversation={(input) => {
            void handleCreateGroupConversation(input);
          }}
          onClose={() => {
            setIsNewGroupOpen(false);
          }}
        />
      ) : null}
      */}
    </section>
    </PageLayout>
  );
}
