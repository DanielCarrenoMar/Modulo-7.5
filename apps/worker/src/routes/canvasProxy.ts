import type { Context } from "hono";
import { hasReplyBlock, stripReplyBlock } from "@modulo7/shared";
import type { StatusCode } from "hono/utils/http-status";
import type { WorkerHonoEnv } from "../appEnv.ts";
import type { WorkerStore } from "../db/repositories.ts";
import { resolveCanvasOrigin, type WebPushDispatchMessage } from "../env.ts";
import { createHeaders } from "../httpUtils.ts";
import { isCanvasProxyMethodAllowed } from "../security/methodPolicy.ts";
import { forwardCanvasApiRequest } from "../services/canvasUpstream.ts";

const CANVAS_PROXY_PREFIX = "/canvas";
const SAFE_UPSTREAM_HEADERS = [
  "content-type",
  "link",
  "cache-control",
  "etag",
  "retry-after",
  "x-rate-limit-remaining",
  "x-request-cost",
] as const;

const COURSE_USERS_PATH_PATTERN = /^\/api\/v1\/courses\/\d+\/users$/;
const SEARCH_RECIPIENTS_PATH_PATTERN = /^\/api\/v1\/search\/recipients$/;
const CONVERSATIONS_PATH_PATTERN = /^\/api\/v1\/conversations(?:\/\d+(?:\/add_message)?)?$/;
const CONVERSATION_SEND_PATH_PATTERN = /^\/api\/v1\/conversations(?:\/\d+\/add_message)?$/;
const USER_PROFILE_PATH_PATTERN = /^\/api\/v1\/users\/(?:self|\d+)(?:\/profile)?$/;

type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractNumericUserId(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return value.trim();
  }
  return null;
}

function isUserRecipient(record: JsonRecord): boolean {
  if (typeof record.type === "string" && record.type !== "user") {
    return false;
  }
  return extractNumericUserId(record.id) !== null;
}

function classifyUserEndpoint(
  upstreamPath: string,
): "course_users" | "recipients" | "conversations" | "user_profile" | null {
  if (COURSE_USERS_PATH_PATTERN.test(upstreamPath)) {
    return "course_users";
  }
  if (SEARCH_RECIPIENTS_PATH_PATTERN.test(upstreamPath)) {
    return "recipients";
  }
  if (CONVERSATIONS_PATH_PATTERN.test(upstreamPath)) {
    return "conversations";
  }
  if (USER_PROFILE_PATH_PATTERN.test(upstreamPath)) {
    return "user_profile";
  }
  return null;
}

function collectCandidateUserIds(
  endpointKind: NonNullable<ReturnType<typeof classifyUserEndpoint>>,
  payload: unknown,
): string[] {
  const ids = new Set<string>();
  const addId = (value: unknown) => {
    const id = extractNumericUserId(value);
    if (id) {
      ids.add(id);
    }
  };

  if (endpointKind === "course_users" && Array.isArray(payload)) {
    for (const item of payload) {
      if (isJsonRecord(item)) {
        addId(item.id);
      }
    }
  } else if (endpointKind === "recipients" && Array.isArray(payload)) {
    for (const item of payload) {
      if (isJsonRecord(item) && isUserRecipient(item)) {
        addId(item.id);
      }
    }
  } else if (endpointKind === "conversations") {
    const conversations = Array.isArray(payload) ? payload : isJsonRecord(payload) ? [payload] : [];
    for (const conv of conversations) {
      if (isJsonRecord(conv) && Array.isArray(conv.participants)) {
        for (const participant of conv.participants) {
          if (isJsonRecord(participant)) {
            addId(participant.id);
          }
        }
      }
    }
  } else if (endpointKind === "user_profile" && isJsonRecord(payload)) {
    addId(payload.id);
  }

  return Array.from(ids);
}

function attachRegisteredFlag(
  endpointKind: NonNullable<ReturnType<typeof classifyUserEndpoint>>,
  payload: unknown,
  registeredIds: Set<string>,
): unknown {
  const withFlag = (record: JsonRecord): JsonRecord => {
    const id = extractNumericUserId(record.id);
    return {
      ...record,
      registered_in_app: id !== null && registeredIds.has(id),
    };
  };

  if (endpointKind === "course_users" && Array.isArray(payload)) {
    return payload.map((item) => (isJsonRecord(item) ? withFlag(item) : item));
  }
  if (endpointKind === "recipients" && Array.isArray(payload)) {
    return payload.map((item) =>
      isJsonRecord(item) && isUserRecipient(item) ? withFlag(item) : item,
    );
  }
  if (endpointKind === "conversations") {
    const enrichConv = (conv: unknown): unknown => {
      if (!isJsonRecord(conv) || !Array.isArray(conv.participants)) {
        return conv;
      }
      return {
        ...conv,
        participants: conv.participants.map((participant) =>
          isJsonRecord(participant) ? withFlag(participant) : participant,
        ),
      };
    };
    return Array.isArray(payload) ? payload.map(enrichConv) : enrichConv(payload);
  }
  if (endpointKind === "user_profile" && isJsonRecord(payload)) {
    return withFlag(payload);
  }

  return payload;
}

async function resolveRegisteredIdsSafe(
  store: WorkerStore | null,
  candidateIds: readonly string[],
): Promise<Set<string>> {
  if (!store || candidateIds.length === 0) {
    return new Set();
  }
  try {
    return await store.getRegisteredUserIds(candidateIds);
  } catch {
    return new Set();
  }
}

function formatChatPushPreview(rawBody: unknown): string {
  if (typeof rawBody !== "string") {
    return "Tienes un nuevo mensaje.";
  }
  const cleanBody = stripReplyBlock(rawBody);
  if (cleanBody.includes("---M7-CALENDAR-START---")) {
    return "Te compartió eventos del calendario";
  }
  const compact = cleanBody.replace(/\s+/g, " ").trim();
  if (!compact) {
    return hasReplyBlock(rawBody) ? "Respondió a un mensaje." : "Tienes un nuevo mensaje.";
  }
  return compact.length > 120 ? `${compact.slice(0, 117)}...` : compact;
}

function pickLatestMessage(messages: readonly unknown[]): JsonRecord | null {
  let best: JsonRecord | null = null;
  let bestTime = Number.NEGATIVE_INFINITY;
  let bestId = Number.NEGATIVE_INFINITY;

  for (const item of messages) {
    if (!isJsonRecord(item)) {
      continue;
    }
    const createdMs =
      typeof item.created_at === "string" ? Date.parse(item.created_at) : Number.NaN;
    const msgId = typeof item.id === "number" && Number.isFinite(item.id) ? item.id : 0;
    const timeScore = Number.isFinite(createdMs) ? createdMs : 0;
    if (best === null || timeScore > bestTime || (timeScore === bestTime && msgId > bestId)) {
      best = item;
      bestTime = timeScore;
      bestId = msgId;
    }
  }
  return best;
}

async function notifyChatRecipients(
  payload: unknown,
  store: WorkerStore | null,
  sendWebPush: (message: WebPushDispatchMessage) => Promise<void>,
): Promise<void> {
  if (!store) {
    return;
  }
  const conversations = Array.isArray(payload) ? payload : isJsonRecord(payload) ? [payload] : [];
  for (const conv of conversations) {
    if (!isJsonRecord(conv)) {
      continue;
    }
    const convId = extractNumericUserId(conv.id);
    if (!convId || !Array.isArray(conv.participants)) {
      continue;
    }

    const latestMessage = Array.isArray(conv.messages) ? pickLatestMessage(conv.messages) : null;
    const authorId = latestMessage ? extractNumericUserId(latestMessage.author_id) : null;
    const preview = formatChatPushPreview(latestMessage?.body ?? conv.last_message);

    let senderName = "Alguien";
    const recipientIds = new Set<string>();
    for (const participant of conv.participants) {
      if (!isJsonRecord(participant)) {
        continue;
      }
      const participantId = extractNumericUserId(participant.id);
      if (!participantId) {
        continue;
      }
      if (authorId && participantId === authorId) {
        const rawName =
          typeof participant.name === "string" && participant.name.trim().length > 0
            ? participant.name.trim()
            : typeof participant.full_name === "string" && participant.full_name.trim().length > 0
              ? participant.full_name.trim()
              : null;
        if (rawName) {
          senderName = rawName;
        }
      } else {
        recipientIds.add(participantId);
      }
    }

    if (recipientIds.size === 0) {
      continue;
    }

    await Promise.all(
      Array.from(recipientIds).map(async (recipientId) => {
        try {
          const user = await store.getUserById(recipientId);
          if (!user || !user.subscription || !user.preferences.messageNotificationsEnabled) {
            return;
          }
          await sendWebPush({
            subscription: user.subscription,
            payload: {
              kind: "chat_message",
              title: `Nuevo mensaje de ${senderName}`,
              body: preview,
              tag: `chat-conversation-${convId}`,
              url: `/chat/${convId}`,
              data: { conversationId: Number(convId) },
            },
          });
        } catch {
          // Push delivery failure must never break the Canvas proxy response.
        }
      }),
    );
  }
}

export async function handleCanvasProxy(c: Context<WorkerHonoEnv>): Promise<Response> {
  const url = new URL(c.req.url);
  if (!isCanvasProxyMethodAllowed(c.req.method, url.pathname)) {
    return c.json({ error: "Method Not Allowed" }, 405);
  }

  const upstreamPath = url.pathname.slice(CANVAS_PROXY_PREFIX.length);
  const canvasOrigin = resolveCanvasOrigin(c.env);
  const upstreamUrl = URL.parse(`${upstreamPath}${url.search}`, canvasOrigin);
  if (!upstreamUrl) {
    return c.json({ error: "Invalid Canvas API path" }, 400);
  }

  try {
    const upstreamResponse = await forwardCanvasApiRequest(
      c.req.raw,
      upstreamUrl,
      c.get("fetchImpl"),
    );
    const responseHeaders = createHeaders();
    for (const headerName of SAFE_UPSTREAM_HEADERS) {
      const value = upstreamResponse.headers.get(headerName);
      if (value !== null) {
        responseHeaders.set(headerName, value);
      }
    }
    responseHeaders.set("Vary", "Authorization, Origin");
    if (c.req.header("Authorization")) {
      responseHeaders.set("Cache-Control", "private, no-cache");
    }

    const endpointKind = classifyUserEndpoint(upstreamPath);
    const contentType = upstreamResponse.headers.get("content-type") ?? "";
    if (endpointKind && upstreamResponse.ok && contentType.includes("application/json")) {
      const rawText = await upstreamResponse.text();
      try {
        const parsed = JSON.parse(rawText) as unknown;
        const candidateIds = collectCandidateUserIds(endpointKind, parsed);
        const registeredIds = await resolveRegisteredIdsSafe(c.get("store"), candidateIds);
        const enriched = attachRegisteredFlag(endpointKind, parsed, registeredIds);

        if (
          c.req.method.toUpperCase() === "POST" &&
          CONVERSATION_SEND_PATH_PATTERN.test(upstreamPath)
        ) {
          const notifyPromise = notifyChatRecipients(parsed, c.get("store"), c.get("sendWebPush"));
          try {
            c.executionCtx.waitUntil(notifyPromise);
          } catch {
            await notifyPromise;
          }
        }

        responseHeaders.delete("etag");
        return c.newResponse(JSON.stringify(enriched), {
          status: upstreamResponse.status as StatusCode,
          headers: responseHeaders,
        });
      } catch {
        return c.newResponse(rawText, {
          status: upstreamResponse.status as StatusCode,
          headers: responseHeaders,
        });
      }
    }

    return c.newResponse(upstreamResponse.body, {
      status: upstreamResponse.status as StatusCode,
      headers: responseHeaders,
    });
  } catch {
    return c.json({ error: "Upstream Canvas request failed" }, 502);
  }
}
