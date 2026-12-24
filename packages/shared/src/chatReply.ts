export interface ChatReplyReference {
  version: 1;
  messageId: number;
  authorName: string;
  preview: string;
}

export interface ParsedReplyMessage {
  reply: ChatReplyReference | null;
  text: string;
}

const REPLY_START_MARKER = "---M7-REPLY-START---";
const REPLY_END_MARKER = "---M7-REPLY-END---";
const MAX_REPLY_PREVIEW_LENGTH = 140;

function normalizePreview(rawPreview: string): string {
  const compact = rawPreview.replace(/\s+/g, " ").trim();
  if (compact.length <= MAX_REPLY_PREVIEW_LENGTH) {
    return compact;
  }
  return `${compact.slice(0, MAX_REPLY_PREVIEW_LENGTH - 3)}...`;
}

/**
 * Serializes a quoted reply metadata block after the message body so plain
 * Canvas Inbox previews (which truncate `last_message`) show the reply text
 * first while allowing structured rendering in-app.
 */
export function serializeReplyMessage(
  reply: Omit<ChatReplyReference, "version">,
  messageText: string,
): string {
  const payload: ChatReplyReference = {
    version: 1,
    messageId: reply.messageId,
    authorName: reply.authorName.trim() || "Usuario",
    preview: normalizePreview(reply.preview),
  };

  const trimmedText = messageText.trim();
  return [
    ...(trimmedText ? [trimmedText] : []),
    REPLY_START_MARKER,
    JSON.stringify(payload),
    REPLY_END_MARKER,
  ].join("\n");
}

export function hasReplyBlock(messageBody: string | null | undefined): boolean {
  return typeof messageBody === "string" && messageBody.includes(REPLY_START_MARKER);
}

export function parseReplyMessage(messageBody: string): ParsedReplyMessage {
  if (!messageBody) {
    return { reply: null, text: "" };
  }

  const startIdx = messageBody.indexOf(REPLY_START_MARKER);
  if (startIdx === -1) {
    return { reply: null, text: messageBody };
  }

  const contentStart = startIdx + REPLY_START_MARKER.length;
  const endIdx = messageBody.indexOf(REPLY_END_MARKER, contentStart);
  if (endIdx === -1) {
    return { reply: null, text: messageBody };
  }

  const rawJson = messageBody.slice(contentStart, endIdx).trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { reply: null, text: messageBody };
  }

  if (typeof parsed !== "object" || parsed === null) {
    return { reply: null, text: messageBody };
  }

  const record = parsed as Record<string, unknown>;
  if (
    record.version !== 1 ||
    typeof record.messageId !== "number" ||
    !Number.isFinite(record.messageId) ||
    typeof record.authorName !== "string"
  ) {
    return { reply: null, text: messageBody };
  }

  const preview = typeof record.preview === "string" ? record.preview : "";
  const before = messageBody.slice(0, startIdx).trim();
  const after = messageBody.slice(endIdx + REPLY_END_MARKER.length).trim();
  const text = [before, after].filter(Boolean).join("\n");

  return {
    reply: {
      version: 1,
      messageId: record.messageId,
      authorName: record.authorName,
      preview,
    },
    text,
  };
}

export function stripReplyBlock(messageBody: string): string {
  if (!messageBody) {
    return "";
  }

  const parsed = parseReplyMessage(messageBody);
  if (parsed.reply !== null) {
    return parsed.text;
  }

  const startIdx = messageBody.indexOf(REPLY_START_MARKER);
  if (startIdx === -1) {
    return messageBody;
  }

  const contentStart = startIdx + REPLY_START_MARKER.length;
  const endIdx = messageBody.indexOf(REPLY_END_MARKER, contentStart);
  const before = messageBody.slice(0, startIdx).trim();
  if (endIdx === -1) {
    return before;
  }

  const after = messageBody.slice(endIdx + REPLY_END_MARKER.length).trim();
  return [before, after].filter(Boolean).join("\n");
}
