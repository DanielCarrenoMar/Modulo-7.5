import type { AiProviderKind, AiReasoningEffort } from "@modulo7/shared";

export interface AiReasoningEffortOption {
  value: AiReasoningEffort;
  label: string;
}

export const AI_REASONING_EFFORT_OPTIONS: readonly AiReasoningEffortOption[] = [
  { value: "minimal", label: "Mínimo" },
  { value: "low", label: "Bajo" },
  { value: "medium", label: "Medio" },
  { value: "high", label: "Alto" },
  { value: "xhigh", label: "Extra alto" },
];

export function getReasoningEffortOptionsForProvider(
  provider: AiProviderKind,
): readonly AiReasoningEffortOption[] {
  if (provider === "anthropic") {
    return AI_REASONING_EFFORT_OPTIONS.filter((option) => option.value !== "minimal");
  }
  return AI_REASONING_EFFORT_OPTIONS;
}

export function getReasoningEffortLabel(effort: AiReasoningEffort): string {
  return (
    AI_REASONING_EFFORT_OPTIONS.find((option) => option.value === effort)?.label ?? effort
  );
}

export interface AiModelOption {
  id: string;
  label: string;
}

export interface AiProviderCatalogEntry {
  kind: AiProviderKind;
  label: string;
  keyPlaceholder: string;
}

export const AI_PROVIDER_CATALOG: Record<AiProviderKind, AiProviderCatalogEntry> = {
  gemini: {
    kind: "gemini",
    label: "Google Gemini",
    keyPlaceholder: "AIza...",
  },
  openrouter: {
    kind: "openrouter",
    label: "OpenRouter",
    keyPlaceholder: "sk-or-...",
  },
  openai: {
    kind: "openai",
    label: "OpenAI",
    keyPlaceholder: "sk-...",
  },
  anthropic: {
    kind: "anthropic",
    label: "Anthropic",
    keyPlaceholder: "sk-ant-...",
  },
  openai_compatible: {
    kind: "openai_compatible",
    label: "Compatible con OpenAI",
    keyPlaceholder: "sk-...",
  },
};

export const AI_PROVIDER_KINDS: readonly AiProviderKind[] = [
  "gemini",
  "openrouter",
  "openai",
  "anthropic",
  "openai_compatible",
];

export type FetchModelsResult =
  | { ok: true; models: AiModelOption[] }
  | { ok: false; error: string };

export async function fetchProviderModels(params: {
  provider: AiProviderKind;
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<FetchModelsResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const apiKey = params.apiKey.trim();

  if (!apiKey) {
    return { ok: false, error: "Ingresa tu API key para cargar los modelos disponibles." };
  }

  try {
    let url: string;
    const headers: Record<string, string> = {};

    switch (params.provider) {
      case "gemini": {
        url = "https://generativelanguage.googleapis.com/v1beta/models";
        headers["x-goog-api-key"] = apiKey;
        break;
      }
      case "openrouter": {
        url = "https://openrouter.ai/api/v1/models";
        headers.Authorization = `Bearer ${apiKey}`;
        break;
      }
      case "openai": {
        url = "https://api.openai.com/v1/models";
        headers.Authorization = `Bearer ${apiKey}`;
        break;
      }
      case "anthropic": {
        url = "https://api.anthropic.com/v1/models";
        headers["x-api-key"] = apiKey;
        headers["anthropic-version"] = "2023-06-01";
        break;
      }
      case "openai_compatible": {
        const cleanBaseUrl = params.baseUrl?.trim().replace(/\/+$/, "") ?? "";
        if (!cleanBaseUrl) {
          return { ok: false, error: "Ingresa la URL base para consultar los modelos." };
        }
        const parsedBase = URL.parse(cleanBaseUrl);
        const isLoopback =
          parsedBase !== null &&
          ["127.0.0.1", "localhost", "[::1]", "::1"].includes(parsedBase.hostname.toLowerCase());
        if (
          !parsedBase ||
          parsedBase.username ||
          parsedBase.password ||
          !(parsedBase.protocol === "https:" || (parsedBase.protocol === "http:" && isLoopback))
        ) {
          return {
            ok: false,
            error: "La URL base debe usar HTTPS (o HTTP únicamente en localhost / 127.0.0.1).",
          };
        }
        url = `${cleanBaseUrl}/models`;
        headers.Authorization = `Bearer ${apiKey}`;
        break;
      }
    }

    const response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal: params.signal,
    });
    if (!response.ok) {
      return {
        ok: false,
        error: `No se pudieron obtener los modelos (HTTP ${response.status}).`,
      };
    }

    const payload = (await response.json()) as Record<string, unknown>;

    if (params.provider === "gemini") {
      const rawModels = Array.isArray(payload.models)
        ? (payload.models as Array<{
            name?: string;
            displayName?: string;
            supportedGenerationMethods?: string[];
          }>)
        : [];
      const models: AiModelOption[] = rawModels
        .filter(
          (item) =>
            typeof item.name === "string" &&
            (!Array.isArray(item.supportedGenerationMethods) ||
              item.supportedGenerationMethods.includes("generateContent")),
        )
        .map((item) => {
          const id = (item.name ?? "").replace(/^models\//, "");
          return {
            id,
            label: item.displayName ? `${item.displayName} (${id})` : id,
          };
        });
      return { ok: true, models };
    }

    const rawData = Array.isArray(payload.data)
      ? (payload.data as Array<{ id?: string; name?: string; display_name?: string }>)
      : [];
    const models: AiModelOption[] = rawData
      .filter(
        (item): item is { id: string; name?: string; display_name?: string } =>
          typeof item.id === "string" && item.id.trim().length > 0,
      )
      .map((item) => ({
        id: item.id,
        label: item.display_name || item.name || item.id,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));

    return { ok: true, models };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, error: "" };
    }
    return {
      ok: false,
      error: "No se pudo consultar la lista de modelos; puedes escribir uno manualmente.",
    };
  }
}
