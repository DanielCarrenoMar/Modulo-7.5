import { createLocalStorageStore } from "../storage/localStorageStore.ts";

export const MCP_SESSION_STORAGE_KEY = "modulo7:mcp-session";
const MCP_CLIENT_ID_STORAGE_KEY = "modulo7:mcp-client-id";

export interface McpSession {
  clientId: string;
  token: string;
  bridgeUrl: string;
  pairedAt: number;
}

function normalizeBridgeUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, "");
}

const clientIdStore = createLocalStorageStore<string | null>({
  key: MCP_CLIENT_ID_STORAGE_KEY,
  fallback: null,
  parse: (raw) => {
    const trimmed = raw?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : null;
  },
  serialize: (value) => {
    const trimmed = value?.trim() ?? "";
    return trimmed.length > 0 ? trimmed : null;
  },
});

const mcpSessionStore = createLocalStorageStore<McpSession | null>({
  key: MCP_SESSION_STORAGE_KEY,
  fallback: null,
  parse: (raw) => {
    if (!raw) {
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<McpSession>;
      if (
        typeof parsed.clientId === "string" &&
        parsed.clientId.length > 0 &&
        typeof parsed.token === "string" &&
        parsed.token.length > 0 &&
        typeof parsed.bridgeUrl === "string" &&
        parsed.bridgeUrl.length > 0
      ) {
        return {
          clientId: parsed.clientId,
          token: parsed.token,
          bridgeUrl: normalizeBridgeUrl(parsed.bridgeUrl),
          pairedAt: typeof parsed.pairedAt === "number" ? parsed.pairedAt : 0,
        };
      }
    } catch {
      // Ignore malformed session payload
    }
    return null;
  },
  serialize: (value) => (value ? JSON.stringify(value) : null),
});

export function getOrCreateMcpClientId(): string {
  const existing = clientIdStore.getSnapshot();
  if (existing) {
    return existing;
  }
  const generated =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `m75-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  clientIdStore.set(generated);
  return generated;
}

export function subscribeMcpSession(listener: () => void): () => void {
  return mcpSessionStore.subscribe(listener);
}

export function getStoredMcpSession(): McpSession | null {
  return mcpSessionStore.getSnapshot();
}

export function setStoredMcpSession(session: McpSession | null): void {
  if (session) {
    mcpSessionStore.set({
      ...session,
      bridgeUrl: normalizeBridgeUrl(session.bridgeUrl),
    });
  } else {
    mcpSessionStore.clear();
  }
}

export function clearMcpSession(): void {
  mcpSessionStore.clear();
}

export function useMcpSession(): McpSession | null {
  return mcpSessionStore.useStoreValue();
}

let inFlightPair: { url: string; promise: Promise<McpSession | null> } | null = null;

export async function pairMcpSession(
  bridgeUrl: string,
  signal?: AbortSignal,
): Promise<McpSession | null> {
  const normalizedUrl = normalizeBridgeUrl(bridgeUrl);
  if (inFlightPair && inFlightPair.url === normalizedUrl) {
    return inFlightPair.promise;
  }

  const clientId = getOrCreateMcpClientId();
  const promise = (async () => {
    try {
      const resp = await fetch(`${normalizedUrl}/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: clientId }),
        signal: signal ?? AbortSignal.timeout(3000),
      });
      if (!resp.ok) {
        return null;
      }
      const data = (await resp.json()) as { token?: string; client_id?: string };
      if (!data.token) {
        return null;
      }
      const resolvedClientId = data.client_id || clientId;
      clientIdStore.set(resolvedClientId);
      const session: McpSession = {
        clientId: resolvedClientId,
        token: data.token,
        bridgeUrl: normalizedUrl,
        pairedAt: Date.now(),
      };
      setStoredMcpSession(session);
      return session;
    } catch {
      return null;
    } finally {
      if (inFlightPair?.url === normalizedUrl) {
        inFlightPair = null;
      }
    }
  })();

  inFlightPair = { url: normalizedUrl, promise };
  return promise;
}

export async function ensureMcpSession(
  bridgeUrl: string,
  signal?: AbortSignal,
): Promise<McpSession | null> {
  const normalizedUrl = normalizeBridgeUrl(bridgeUrl);
  const existing = getStoredMcpSession();
  if (existing && existing.bridgeUrl === normalizedUrl && existing.token) {
    return existing;
  }
  return pairMcpSession(normalizedUrl, signal);
}

export async function fetchMcpWithSession(
  bridgeUrl: string,
  path: string,
  init: RequestInit = {},
  options?: { allowImplicitPair?: boolean },
): Promise<Response> {
  const normalizedUrl = normalizeBridgeUrl(bridgeUrl);
  const allowImplicitPair = options?.allowImplicitPair ?? true;

  let session = getStoredMcpSession();
  if (!session || session.bridgeUrl !== normalizedUrl) {
    session = allowImplicitPair
      ? await pairMcpSession(normalizedUrl, init.signal ?? undefined)
      : null;
  }

  const sendWithSession = (activeSession: McpSession | null) => {
    const headers = new Headers(init.headers);
    if (activeSession?.token) {
      headers.set("Authorization", `Bearer ${activeSession.token}`);
    }
    return fetch(`${normalizedUrl}${path}`, {
      ...init,
      headers,
    });
  };

  let resp = await sendWithSession(session);
  if (resp.status === 401 && allowImplicitPair) {
    const refreshed = await pairMcpSession(normalizedUrl, init.signal ?? undefined);
    if (refreshed && refreshed.token !== session?.token) {
      resp = await sendWithSession(refreshed);
    }
  }
  return resp;
}
