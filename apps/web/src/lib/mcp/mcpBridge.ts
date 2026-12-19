import {
  clearMcpSession,
  fetchMcpWithSession,
  getStoredMcpSession,
  pairMcpSession,
} from "../auth/mcpSession.ts";
import { createLocalStorageStore } from "../sync/localStorageStore.ts";

export const MCP_BRIDGE_STORAGE_KEY = "modulo7:mcp-bridge";
export const DEFAULT_MCP_BRIDGE_URL = "http://127.0.0.1:8765";

export interface McpBridgeConfig {
  enabled: boolean;
  url: string;
}

const DEFAULT_CONFIG: McpBridgeConfig = {
  enabled: false,
  url: DEFAULT_MCP_BRIDGE_URL,
};

const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export function isLoopbackBridgeUrl(rawUrl: string): boolean {
  const parsed = URL.parse(rawUrl.trim());
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  return LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase());
}

export function normalizeMcpBridgeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return DEFAULT_MCP_BRIDGE_URL;
  }
  if (!isLoopbackBridgeUrl(trimmed)) {
    return DEFAULT_MCP_BRIDGE_URL;
  }
  const parsed = URL.parse(trimmed);
  return parsed ? parsed.toString().replace(/\/+$/, "") : DEFAULT_MCP_BRIDGE_URL;
}

function parseConfig(raw: string | null): McpBridgeConfig {
  if (!raw) {
    return DEFAULT_CONFIG;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<McpBridgeConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      url:
        typeof parsed.url === "string" ? normalizeMcpBridgeUrl(parsed.url) : DEFAULT_MCP_BRIDGE_URL,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

const mcpBridgeStore = createLocalStorageStore<McpBridgeConfig>({
  key: MCP_BRIDGE_STORAGE_KEY,
  fallback: DEFAULT_CONFIG,
  parse: parseConfig,
  serialize: (value) => JSON.stringify(value),
});

export function getMcpBridgeConfig(): McpBridgeConfig {
  return mcpBridgeStore.getSnapshot();
}

export function setMcpBridgeConfig(patch: Partial<McpBridgeConfig>): McpBridgeConfig {
  const current = mcpBridgeStore.getSnapshot();
  const nextUrl = patch.url !== undefined ? normalizeMcpBridgeUrl(patch.url) : current.url;
  const next: McpBridgeConfig = {
    enabled: patch.enabled ?? current.enabled,
    url: nextUrl,
  };
  mcpBridgeStore.set(next);
  const storedSession = getStoredMcpSession();
  if (storedSession && storedSession.bridgeUrl !== nextUrl) {
    clearMcpSession();
  }
  return next;
}

export async function pairMcpBridge(url?: string, signal?: AbortSignal): Promise<string | null> {
  const baseUrl = normalizeMcpBridgeUrl(url ?? getMcpBridgeConfig().url);
  const session = await pairMcpSession(baseUrl, signal);
  return session?.token ?? null;
}

export async function fetchMcpBridgeWithAuth(
  path: string,
  init: RequestInit = {},
  options?: { baseUrl?: string; allowImplicitPair?: boolean },
): Promise<Response> {
  const baseUrl = normalizeMcpBridgeUrl(options?.baseUrl ?? getMcpBridgeConfig().url);
  return fetchMcpWithSession(baseUrl, path, init, {
    allowImplicitPair: options?.allowImplicitPair,
  });
}

export function useMcpBridgeConfig(): McpBridgeConfig {
  return mcpBridgeStore.useStoreValue();
}

export interface McpBridgeStatus {
  ok: boolean;
  hasDocument?: boolean;
  filename?: string;
  markdownChars?: number;
  syncedFilesCount?: number;
  coursesCount?: number;
  modulesCount?: number;
  calendarEventsCount?: number;
  error?: string;
}

export async function checkMcpBridgeHealth(url: string): Promise<McpBridgeStatus> {
  const baseUrl = normalizeMcpBridgeUrl(url);
  try {
    const healthResp = await fetch(`${baseUrl}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!healthResp.ok) {
      return { ok: false, error: `HTTP ${healthResp.status}` };
    }
    const healthData = (await healthResp.json()) as {
      synced_files_count?: number;
      courses_count?: number;
      modules_count?: number;
      calendar_events_count?: number;
    };
    const activeResp = await fetchMcpBridgeWithAuth(
      "/active-document",
      { signal: AbortSignal.timeout(3000) },
      { baseUrl, allowImplicitPair: true },
    );
    if (!activeResp.ok) {
      return {
        ok: true,
        syncedFilesCount: healthData.synced_files_count,
        coursesCount: healthData.courses_count,
        modulesCount: healthData.modules_count,
        calendarEventsCount: healthData.calendar_events_count,
      };
    }
    const data = (await activeResp.json()) as {
      has_document?: boolean;
      filename?: string;
      markdown_chars?: number;
    };
    return {
      ok: true,
      hasDocument: Boolean(data.has_document),
      filename: data.filename,
      markdownChars: data.markdown_chars,
      syncedFilesCount: healthData.synced_files_count,
      coursesCount: healthData.courses_count,
      modulesCount: healthData.modules_count,
      calendarEventsCount: healthData.calendar_events_count,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "No se pudo conectar al bridge.",
    };
  }
}

export async function sendActiveDocumentToMcpBridge(params: {
  blob: Blob;
  displayName: string;
  fileId: number;
  baseUrl?: string;
  signal?: AbortSignal;
}): Promise<boolean> {
  const config = getMcpBridgeConfig();
  if (!config.enabled) {
    return false;
  }
  try {
    const resp = await fetchMcpBridgeWithAuth(
      "/active-document",
      {
        method: "POST",
        headers: {
          "Content-Type": params.blob.type || "application/octet-stream",
          "X-File-Name": encodeURIComponent(params.displayName),
          "X-File-Id": String(params.fileId),
        },
        body: params.blob,
        signal: params.signal,
      },
      { baseUrl: params.baseUrl },
    );
    return resp.ok;
  } catch {
    return false;
  }
}

export async function sendActiveDocumentPageToMcpBridge(params: {
  fileId: number;
  page: number;
  totalPages?: number;
  baseUrl?: string;
  signal?: AbortSignal;
}): Promise<boolean> {
  const config = getMcpBridgeConfig();
  if (!config.enabled) {
    return false;
  }
  try {
    const resp = await fetchMcpBridgeWithAuth(
      "/active-document/page",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          file_id: params.fileId,
          page: params.page,
          ...(params.totalPages !== undefined ? { total_pages: params.totalPages } : {}),
        }),
        signal: params.signal,
      },
      { baseUrl: params.baseUrl },
    );
    return resp.ok;
  } catch {
    return false;
  }
}
