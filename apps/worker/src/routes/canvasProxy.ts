import type { Context } from "hono";
import type { StatusCode } from "hono/utils/http-status";
import type { WorkerHonoEnv } from "../appEnv.ts";
import type { WorkerStore } from "../db/repositories.ts";
import { resolveCanvasOrigin } from "../env.ts";
import { createHeaders } from "../httpUtils.ts";
import { isCanvasProxyMethodAllowed } from "../security/methodPolicy.ts";
import { forwardCanvasApiRequest } from "../services/canvasUpstream.ts";

const CANVAS_PROXY_PREFIX = "/canvas";
const SAFE_UPSTREAM_HEADERS = ["content-type", "link", "cache-control", "etag"] as const;

const COURSE_USERS_PATH_PATTERN = /^\/api\/v1\/courses\/\d+\/users$/;
const SEARCH_RECIPIENTS_PATH_PATTERN = /^\/api\/v1\/search\/recipients$/;
const CONVERSATIONS_PATH_PATTERN = /^\/api\/v1\/conversations(?:\/\d+(?:\/add_message)?)?$/;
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

    const endpointKind = classifyUserEndpoint(upstreamPath);
    const contentType = upstreamResponse.headers.get("content-type") ?? "";
    if (endpointKind && upstreamResponse.ok && contentType.includes("application/json")) {
      const rawText = await upstreamResponse.text();
      try {
        const parsed = JSON.parse(rawText) as unknown;
        const candidateIds = collectCandidateUserIds(endpointKind, parsed);
        const registeredIds = await resolveRegisteredIdsSafe(c.get("store"), candidateIds);
        const enriched = attachRegisteredFlag(endpointKind, parsed, registeredIds);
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
