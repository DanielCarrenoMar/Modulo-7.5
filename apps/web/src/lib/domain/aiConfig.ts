import type { AiProviderConfig, AiProviderKind, AiReasoningEffort } from "@modulo7/shared";
import { useSyncExternalStore } from "react";

const AI_PROVIDER_CONFIG_STORAGE_KEY = "modulo7:ai-provider-config";

const VALID_PROVIDERS: ReadonlySet<AiProviderKind> = new Set([
  "gemini",
  "openrouter",
  "openai",
  "anthropic",
  "openai_compatible",
]);

const VALID_REASONING_EFFORTS: ReadonlySet<AiReasoningEffort> = new Set([
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
]);

type StoreListener = () => void;

let listeners: StoreListener[] = [];
let cachedRaw: string | null | undefined;
let cachedValue: AiProviderConfig | null = null;

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribeAiProviderConfig(listener: StoreListener): () => void {
  listeners = [...listeners, listener];
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === AI_PROVIDER_CONFIG_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners = listeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
  };
}

function parseAiProviderConfig(raw: string | null): AiProviderConfig | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<AiProviderConfig> | null;
    if (!parsed || typeof parsed !== "object") {
      return null;
    }

    if (
      typeof parsed.provider !== "string" ||
      !VALID_PROVIDERS.has(parsed.provider as AiProviderKind) ||
      typeof parsed.apiKey !== "string" ||
      parsed.apiKey.trim().length === 0 ||
      typeof parsed.model !== "string" ||
      parsed.model.trim().length === 0
    ) {
      return null;
    }

    const config: AiProviderConfig = {
      provider: parsed.provider as AiProviderKind,
      apiKey: parsed.apiKey,
      model: parsed.model,
      ...(typeof parsed.baseUrl === "string" && parsed.baseUrl.trim().length > 0
        ? { baseUrl: parsed.baseUrl }
        : {}),
      ...(typeof parsed.useWorkerProxy === "boolean"
        ? { useWorkerProxy: parsed.useWorkerProxy }
        : {}),
      ...(typeof parsed.reasoningEffort === "string" &&
      VALID_REASONING_EFFORTS.has(parsed.reasoningEffort as AiReasoningEffort)
        ? { reasoningEffort: parsed.reasoningEffort as AiReasoningEffort }
        : {}),
    };

    return config;
  } catch {
    return null;
  }
}

export function getStoredAiProviderConfig(): AiProviderConfig | null {
  const raw = localStorage.getItem(AI_PROVIDER_CONFIG_STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedValue = parseAiProviderConfig(raw);
  }
  return cachedValue;
}

export function saveAiProviderConfig(config: AiProviderConfig): void {
  const normalized: AiProviderConfig = {
    provider: config.provider,
    apiKey: config.apiKey,
    model: config.model,
    ...(typeof config.baseUrl === "string" && config.baseUrl.trim().length > 0
      ? { baseUrl: config.baseUrl }
      : {}),
    ...(typeof config.useWorkerProxy === "boolean"
      ? { useWorkerProxy: config.useWorkerProxy }
      : {}),
    ...(config.reasoningEffort && VALID_REASONING_EFFORTS.has(config.reasoningEffort)
      ? { reasoningEffort: config.reasoningEffort }
      : {}),
  };

  const serialized = JSON.stringify(normalized);
  localStorage.setItem(AI_PROVIDER_CONFIG_STORAGE_KEY, serialized);
  cachedRaw = serialized;
  cachedValue = normalized;
  notifyListeners();
}

export function clearAiProviderConfig(): void {
  localStorage.removeItem(AI_PROVIDER_CONFIG_STORAGE_KEY);
  cachedRaw = null;
  cachedValue = null;
  notifyListeners();
}

export function useAiProviderConfig(): AiProviderConfig | null {
  return useSyncExternalStore(subscribeAiProviderConfig, getStoredAiProviderConfig, () => null);
}
