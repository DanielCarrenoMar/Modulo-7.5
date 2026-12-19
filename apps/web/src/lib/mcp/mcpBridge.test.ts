import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearMcpSession, getStoredMcpSession, setStoredMcpSession } from "../auth/mcpSession.ts";
import {
  checkMcpBridgeHealth,
  MCP_BRIDGE_STORAGE_KEY,
  pairMcpBridge,
  sendActiveDocumentToMcpBridge,
  setMcpBridgeConfig,
} from "./mcpBridge.ts";

describe("mcpBridge implicit pairing with mcpSession", () => {
  beforeEach(() => {
    localStorage.removeItem(MCP_BRIDGE_STORAGE_KEY);
    clearMcpSession();
    setMcpBridgeConfig({
      enabled: true,
      url: "http://127.0.0.1:8765",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem(MCP_BRIDGE_STORAGE_KEY);
    clearMcpSession();
  });

  it("pairs implicitly and stores session in mcpSession on first authenticated request", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/pair")) {
        return new Response(
          JSON.stringify({ ok: true, paired: true, client_id: "test-client-1", token: "tok-123" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      const auth = new Headers(init?.headers).get("Authorization");
      if (url.endsWith("/active-document")) {
        expect(auth).toBe("Bearer tok-123");
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const ok = await sendActiveDocumentToMcpBridge({
      blob: new Blob(["hello"], { type: "text/plain" }),
      displayName: "hello.txt",
      fileId: 42,
    });

    expect(ok).toBe(true);
    expect(getStoredMcpSession()?.token).toBe("tok-123");
    expect(getStoredMcpSession()?.bridgeUrl).toBe("http://127.0.0.1:8765");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("re-pairs automatically on 401 and retries once", async () => {
    setStoredMcpSession({
      clientId: "test-client-1",
      token: "stale-tok",
      bridgeUrl: "http://127.0.0.1:8765",
      pairedAt: Date.now(),
    });
    let activeCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/pair")) {
        return new Response(
          JSON.stringify({
            ok: true,
            paired: true,
            client_id: "test-client-1",
            token: "fresh-tok",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/active-document")) {
        activeCalls += 1;
        const auth = new Headers(init?.headers).get("Authorization");
        if (activeCalls === 1) {
          expect(auth).toBe("Bearer stale-tok");
          return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
        }
        expect(auth).toBe("Bearer fresh-tok");
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const ok = await sendActiveDocumentToMcpBridge({
      blob: new Blob(["hello"], { type: "text/plain" }),
      displayName: "hello.txt",
      fileId: 42,
    });

    expect(ok).toBe(true);
    expect(getStoredMcpSession()?.token).toBe("fresh-tok");
    expect(activeCalls).toBe(2);
  });

  it("checks health and pairs when checking bridge status", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(JSON.stringify({ ok: true, synced_files_count: 3 }), { status: 200 });
      }
      if (url.endsWith("/pair")) {
        return new Response(
          JSON.stringify({
            ok: true,
            paired: true,
            client_id: "test-client-1",
            token: "tok-health",
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/active-document")) {
        expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer tok-health");
        return new Response(
          JSON.stringify({ has_document: true, filename: "doc.pdf", markdown_chars: 120 }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const status = await checkMcpBridgeHealth("http://127.0.0.1:8765");
    expect(status.ok).toBe(true);
    expect(status.hasDocument).toBe(true);
    expect(status.filename).toBe("doc.pdf");
    expect(await pairMcpBridge("http://127.0.0.1:8765")).toBe("tok-health");
  });
});
