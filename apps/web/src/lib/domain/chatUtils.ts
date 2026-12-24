import {
  hasReplyBlock,
  parseReplyMessage,
  parseSharedCalendarMessage,
  stripReplyBlock,
  type SharedCalendarMessagePayload,
} from "@modulo7/shared";
import type {
  CanvasConversation,
  CanvasConversationAttachment,
  CanvasConversationMessage,
  CanvasConversationParticipant,
} from "../canvas/canvasRepository.ts";
import { parseTelegramMarkdown, type BlockNode, type InlineNode } from "../ui/telegramMarkdown.ts";

const MESSAGE_GROUP_GAP_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function getOtherParticipant(
  conversation: CanvasConversation,
  selfId: number | undefined,
): CanvasConversationParticipant | null {
  const participants = conversation.participants ?? [];
  const other = participants.find((p) => p.id !== selfId);
  return other ?? participants[0] ?? null;
}

export function isGroupConversation(conversation: CanvasConversation): boolean {
  return (conversation.participants?.length ?? 0) > 2;
}

export function getConversationDisplayTitle(
  conversation: CanvasConversation,
  selfId: number | undefined,
): string {
  if (isGroupConversation(conversation)) {
    const subject = conversation.subject?.trim();
    if (subject) {
      return subject;
    }
    const others = (conversation.participants ?? [])
      .filter((p) => p.id !== selfId)
      .map((p) => p.name);
    if (others.length > 0) {
      return others.slice(0, 3).join(", ");
    }
  }
  const other = getOtherParticipant(conversation, selfId);
  return other?.name ?? conversation.subject ?? "Conversación";
}

export function formatFirstAndLastName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.includes(",")) {
    const [surnamesRaw, givenNamesRaw] = trimmed.split(",", 2);
    const firstGiven = givenNamesRaw?.trim().split(/\s+/)[0] ?? "";
    const firstSurname = surnamesRaw?.trim().split(/\s+/)[0] ?? "";
    return [firstGiven, firstSurname].filter(Boolean).join(" ") || trimmed;
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length <= 2) {
    return parts.join(" ");
  }
  if (parts.length === 3) {
    return `${parts[0]} ${parts[1]}`;
  }
  return `${parts[0]} ${parts[2]}`;
}

export function getConversationShortDisplayTitle(
  conversation: CanvasConversation,
  selfId: number | undefined,
): string {
  if (isGroupConversation(conversation)) {
    return getConversationDisplayTitle(conversation, selfId);
  }
  const other = getOtherParticipant(conversation, selfId);
  if (other?.name) {
    return formatFirstAndLastName(other.name) || other.name;
  }
  return conversation.subject ?? "Conversación";
}

export function getParticipantInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) {
    return "?";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
}

export function formatMessageTime(isoDate: string | null | undefined): string {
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

export function formatLastConnection(isoDate: string | null | undefined): string {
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

export function stripSharedCalendarBlock(body: string): string {
  const markerIndex = body.indexOf("---M7-CALENDAR-START---");
  if (markerIndex === -1) {
    return body;
  }
  return body.slice(0, markerIndex).trim();
}

export function getCleanMessageText(body: string | null | undefined): string {
  if (!body) {
    return "";
  }
  return stripSharedCalendarBlock(stripReplyBlock(body));
}

export function getConversationPreviewText(body: string | null | undefined): string {
  if (!body) {
    return "";
  }
  const clean = stripReplyBlock(body);
  const parsed = parseSharedCalendarMessage(clean);
  if (parsed) {
    return parsed.calendarName ? `Calendario: ${parsed.calendarName}` : "Calendario compartido";
  }
  const withoutCalendar = stripSharedCalendarBlock(clean);
  if (withoutCalendar) {
    return withoutCalendar;
  }
  if (clean.includes("---M7-CALENDAR-START---")) {
    return "Calendario compartido";
  }
  if (hasReplyBlock(body)) {
    return "Respondió a un mensaje";
  }
  return "";
}

export function sortMessagesChronologically(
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

export function mergeConversationUpdate(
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

export function deduplicateConversations(
  conversations: readonly CanvasConversation[],
  selfId: number | undefined,
): {
  uniqueConversations: CanvasConversation[];
  existingParticipantIds: Set<number>;
} {
  const seenParticipant = new Set<number>();
  const seenGroupIds = new Set<number>();
  const result: CanvasConversation[] = [];

  for (const conv of conversations) {
    if (isGroupConversation(conv)) {
      if (seenGroupIds.has(conv.id)) {
        continue;
      }
      seenGroupIds.add(conv.id);
      result.push(conv);
      continue;
    }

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
}

function toLocalDayKey(isoDate: string): string {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) {
    return "sin-fecha";
  }
  const d = Reflect.construct(Date, [ts]) as Date;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatStickyDateLabel(dayKey: string, nowMs = Date.now()): string {
  if (dayKey === "sin-fecha") {
    return "Mensajes";
  }
  const todayKey = toLocalDayKey((Reflect.construct(Date, [nowMs]) as Date).toISOString());
  const yesterdayKey = toLocalDayKey(
    (Reflect.construct(Date, [nowMs - DAY_MS]) as Date).toISOString(),
  );
  if (dayKey === todayKey) {
    return "Hoy";
  }
  if (dayKey === yesterdayKey) {
    return "Ayer";
  }

  const [y, m, d] = dayKey.split("-").map(Number);
  const dateObj = Reflect.construct(Date, [y, (m ?? 1) - 1, d ?? 1]) as Date;
  const currentYear = (Reflect.construct(Date, [nowMs]) as Date).getFullYear();
  return dateObj.toLocaleDateString("es-VE", {
    weekday: "long",
    day: "numeric",
    month: "short",
    ...(y !== currentYear ? { year: "numeric" } : {}),
  });
}

export interface GroupedMessageItem {
  message: CanvasConversationMessage;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
}

export interface MessageDateGroup {
  dayKey: string;
  label: string;
  items: GroupedMessageItem[];
}

export function groupMessagesForDisplay(
  messages: readonly CanvasConversationMessage[],
  nowMs = Date.now(),
): MessageDateGroup[] {
  const sorted = sortMessagesChronologically(messages);
  const groups: MessageDateGroup[] = [];

  for (const msg of sorted) {
    const dayKey = toLocalDayKey(msg.created_at);
    let dateGroup = groups[groups.length - 1];
    if (!dateGroup || dateGroup.dayKey !== dayKey) {
      dateGroup = {
        dayKey,
        label: formatStickyDateLabel(dayKey, nowMs),
        items: [],
      };
      groups.push(dateGroup);
    }

    const prevItem = dateGroup.items[dateGroup.items.length - 1];
    const prevMsg = prevItem?.message;
    const prevTs = prevMsg ? Date.parse(prevMsg.created_at) : Number.NaN;
    const curTs = Date.parse(msg.created_at);
    const sameAuthor = Boolean(prevMsg && prevMsg.author_id === msg.author_id);
    const withinGap =
      Number.isFinite(prevTs) &&
      Number.isFinite(curTs) &&
      Math.abs(curTs - prevTs) <= MESSAGE_GROUP_GAP_MS;

    const isConsecutive = sameAuthor && withinGap;
    if (prevItem && isConsecutive) {
      prevItem.isLastInGroup = false;
    }

    dateGroup.items.push({
      message: msg,
      isFirstInGroup: !isConsecutive,
      isLastInGroup: true,
    });
  }

  return groups;
}

export function filterChatMessages(
  messages: readonly CanvasConversationMessage[],
  options: { query?: string; authorId?: number | null },
): CanvasConversationMessage[] {
  const normalizedQuery = options.query?.trim().toLowerCase() ?? "";
  const authorId = options.authorId ?? null;

  return sortMessagesChronologically(messages).filter((msg) => {
    if (authorId !== null && msg.author_id !== authorId) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    const { reply, text } = parseReplyMessage(msg.body);
    const cal = parseSharedCalendarMessage(text);
    const searchableParts = [
      getCleanMessageText(msg.body),
      reply?.preview ?? "",
      reply?.authorName ?? "",
      cal?.calendarName ?? "",
      ...(cal?.events.map((e) => `${e.title} ${e.courseName ?? ""}`) ?? []),
      ...(msg.attachments?.map((a) => a.display_name || a.filename || "") ?? []),
    ];
    return searchableParts.join(" ").toLowerCase().includes(normalizedQuery);
  });
}

function collectLinksFromInlineNodes(nodes: readonly InlineNode[], out: Set<string>): void {
  for (const node of nodes) {
    if (node.type === "link") {
      out.add(node.href);
    } else if (
      node.type === "bold" ||
      node.type === "italic" ||
      node.type === "underline" ||
      node.type === "strike" ||
      node.type === "spoiler"
    ) {
      collectLinksFromInlineNodes(node.children, out);
    }
  }
}

function collectLinksFromBlockNodes(nodes: readonly BlockNode[], out: Set<string>): void {
  for (const block of nodes) {
    if (block.type === "list") {
      for (const item of block.items) {
        collectLinksFromInlineNodes(item, out);
      }
    } else if (block.type !== "codeblock") {
      collectLinksFromInlineNodes(block.children, out);
    }
  }
}

export interface ConversationAssets {
  calendars: Array<{
    messageId: number;
    createdAt: string;
    payload: SharedCalendarMessagePayload;
  }>;
  links: string[];
  attachments: Array<{
    messageId: number;
    createdAt: string;
    attachment: CanvasConversationAttachment;
  }>;
}

export function extractConversationAssets(
  messages: readonly CanvasConversationMessage[],
): ConversationAssets {
  const calendars: ConversationAssets["calendars"] = [];
  const linkSet = new Set<string>();
  const attachments: ConversationAssets["attachments"] = [];

  for (const msg of sortMessagesChronologically(messages)) {
    const clean = stripReplyBlock(msg.body);
    const cal = parseSharedCalendarMessage(clean);
    if (cal) {
      calendars.push({ messageId: msg.id, createdAt: msg.created_at, payload: cal });
    } else if (clean) {
      const blocks = parseTelegramMarkdown(clean);
      collectLinksFromBlockNodes(blocks, linkSet);
    }

    for (const att of msg.attachments ?? []) {
      attachments.push({ messageId: msg.id, createdAt: msg.created_at, attachment: att });
    }
  }

  return {
    calendars: calendars.reverse(),
    links: Array.from(linkSet),
    attachments: attachments.reverse(),
  };
}

export type MarkdownToolbarAction =
  | "bold"
  | "italic"
  | "strike"
  | "code"
  | "codeblock"
  | "quote"
  | "link"
  | "spoiler";

export function applyMarkdownFormat(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  action: MarkdownToolbarAction,
): { nextText: string; nextSelectionStart: number; nextSelectionEnd: number } {
  const before = text.slice(0, selectionStart);
  const selected = text.slice(selectionStart, selectionEnd);
  const after = text.slice(selectionEnd);

  const wrap = (prefix: string, suffix: string, placeholder: string) => {
    const content = selected || placeholder;
    const nextText = `${before}${prefix}${content}${suffix}${after}`;
    const start = before.length + prefix.length;
    return {
      nextText,
      nextSelectionStart: start,
      nextSelectionEnd: start + content.length,
    };
  };

  switch (action) {
    case "bold":
      return wrap("**", "**", "texto");
    case "italic":
      return wrap("_", "_", "texto");
    case "strike":
      return wrap("~~", "~~", "texto");
    case "code":
      return wrap("`", "`", "código");
    case "spoiler":
      return wrap("||", "||", "spoiler");
    case "codeblock": {
      const content = selected || "código";
      const prefix = before && !before.endsWith("\n") ? "\n```\n" : "```\n";
      const suffix = after && !after.startsWith("\n") ? "\n```\n" : "\n```";
      const nextText = `${before}${prefix}${content}${suffix}${after}`;
      const start = before.length + prefix.length;
      return { nextText, nextSelectionStart: start, nextSelectionEnd: start + content.length };
    }
    case "quote": {
      const content = selected || "cita";
      const quoted = content
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n");
      const prefix = before && !before.endsWith("\n") ? "\n" : "";
      const nextText = `${before}${prefix}${quoted}${after}`;
      const start = before.length + prefix.length;
      return { nextText, nextSelectionStart: start, nextSelectionEnd: start + quoted.length };
    }
    case "link": {
      const label = selected || "enlace";
      const prefix = "[";
      const mid = "](https://";
      const suffix = ")";
      const nextText = `${before}${prefix}${label}${mid}${suffix}${after}`;
      const urlStart = before.length + prefix.length + label.length + 2;
      return {
        nextText,
        nextSelectionStart: urlStart,
        nextSelectionEnd: urlStart + "https://".length,
      };
    }
  }
}
