import { useState } from "react";
import {
  checkMcpBridgeHealth,
  DEFAULT_MCP_BRIDGE_URL,
  pairMcpBridge,
  setMcpBridgeConfig,
  useMcpBridgeConfig,
  type McpBridgeStatus,
} from "../../../lib/mcp/mcpBridge.ts";
import { syncLibraryToMcpBridge } from "../../../lib/mcp/mcpSync.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { SettingsGroup } from "../component/SettingsShared.tsx";

export function McpSettingsPage() {
  const config = useMcpBridgeConfig();
  const [urlInput, setUrlInput] = useState(config.url);
  const [isTesting, setIsTesting] = useState(false);
  const [status, setStatus] = useState<McpBridgeStatus | null>(null);

  function handleToggle() {
    const next = setMcpBridgeConfig({ enabled: !config.enabled, url: urlInput });
    setUrlInput(next.url);
    if (!next.enabled) {
      setStatus(null);
    }
    if (next.enabled) {
      void pairMcpBridge(next.url);
    }
    toast.info(
      next.enabled
        ? "MCP local activado. Sincronizando biblioteca y calendario..."
        : "MCP local desactivado.",
    );
    if (next.enabled) {
      void syncLibraryToMcpBridge();
    }
  }

  function handleSaveUrl() {
    const next = setMcpBridgeConfig({ url: urlInput });
    setUrlInput(next.url);
    toast.info("URL del bridge MCP guardada.");
  }

  async function handleTestConnection() {
    if (isTesting) {
      return;
    }
    setIsTesting(true);
    try {
      const next = setMcpBridgeConfig({ url: urlInput });
      setUrlInput(next.url);
      const result = await checkMcpBridgeHealth(next.url);
      setStatus(result);
      if (result.ok) {
        toast.info("Bridge MCP conectado.");
      } else {
        toast.error("No se pudo conectar al bridge MCP local.");
      }
    } finally {
      setIsTesting(false);
    }
  }

  return (
    <div className="space-y-4">
      <SettingsGroup title="MCP Local">
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <label htmlFor="mcp-bridge-switch" className="min-w-0 flex-1 cursor-pointer">
            <span className="block text-sm font-semibold text-[var(--text-primary)]">
              Activar MCP
            </span>
          </label>
          <button
            id="mcp-bridge-switch"
            type="button"
            role="switch"
            aria-checked={config.enabled}
            aria-label="Activar MCP"
            onClick={handleToggle}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition ${
              config.enabled ? "bg-[var(--brand-primary)]" : "bg-[var(--surface-border)]"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                config.enabled ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>

        {config.enabled ? (
          <div className="space-y-3 px-4 py-3">
            <div className="space-y-1">
              <label
                htmlFor="mcp-bridge-url"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                URL del bridge HTTP local
              </label>
              <input
                id="mcp-bridge-url"
                type="url"
                value={urlInput}
                onChange={(event) => {
                  setUrlInput(event.target.value);
                }}
                placeholder={DEFAULT_MCP_BRIDGE_URL}
                className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSaveUrl}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)]"
              >
                Guardar URL
              </button>
              <button
                type="button"
                disabled={isTesting}
                onClick={() => {
                  void handleTestConnection();
                }}
                className="rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {isTesting ? "Probando..." : "Probar conexión"}
              </button>
            </div>

            {status && !status.ok ? (
              <output className="block rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
                <span>
                  Sin conexión: {status.error ?? "verifica que el servidor MCP esté activo."}
                </span>
              </output>
            ) : null}
          </div>
        ) : null}
      </SettingsGroup>
    </div>
  );
}
