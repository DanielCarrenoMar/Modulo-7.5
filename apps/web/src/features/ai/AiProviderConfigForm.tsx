import type { AiProviderConfig, AiProviderKind, AiReasoningEffort } from "@modulo7/shared";
import { ArrowsClockwise, Eye, EyeSlash } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import {
  clearAiProviderConfig,
  saveAiProviderConfig,
  useAiProviderConfig,
} from "../../lib/domain/aiConfig.ts";
import {
  AI_PROVIDER_CATALOG,
  AI_PROVIDER_KINDS,
  fetchProviderModels,
  getReasoningEffortOptionsForProvider,
  type AiModelOption,
} from "../../lib/domain/aiModels.ts";

const CUSTOM_MODEL_SENTINEL = "__custom__";

export interface AiProviderConfigFormProps {
  onSaved?: (config: AiProviderConfig) => void;
  onCleared?: () => void;
}

export function AiProviderConfigForm({ onSaved, onCleared }: AiProviderConfigFormProps) {
  const savedConfig = useAiProviderConfig();
  const initialProvider: AiProviderKind = savedConfig?.provider ?? "gemini";

  const [provider, setProvider] = useState<AiProviderKind>(initialProvider);
  const [model, setModel] = useState<string>(savedConfig?.model ?? "");
  const [reasoningEffort, setReasoningEffort] = useState<AiReasoningEffort | "">(
    savedConfig?.reasoningEffort ?? "",
  );
  const [apiKey, setApiKey] = useState<string>(savedConfig?.apiKey ?? "");
  const [showApiKey, setShowApiKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState<string>(savedConfig?.baseUrl ?? "");
  const [fetchedModelsByProvider, setFetchedModelsByProvider] = useState<
    Partial<Record<AiProviderKind, AiModelOption[]>>
  >({});
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [modelsFeedback, setModelsFeedback] = useState<string | null>(null);
  const [forceCustomModel, setForceCustomModel] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const catalogEntry = AI_PROVIDER_CATALOG[provider];
  const availableModels = fetchedModelsByProvider[provider] ?? [];
  const effortOptions = getReasoningEffortOptionsForProvider(provider);
  const hasApiKey = apiKey.trim().length > 0;
  const isSavedModelNotFetchedYet =
    Boolean(model) && !forceCustomModel && availableModels.length === 0;
  const isModelInList = availableModels.some((item) => item.id === model);

  let selectValue = model;
  if (forceCustomModel || (model && availableModels.length > 0 && !isModelInList)) {
    selectValue = CUSTOM_MODEL_SENTINEL;
  }

  const loadModels = useCallback(
    async (signal?: AbortSignal) => {
      const trimmedKey = apiKey.trim();
      if (!trimmedKey) {
        return;
      }
      if (provider === "openai_compatible" && !baseUrl.trim()) {
        return;
      }

      setIsLoadingModels(true);
      setModelsFeedback(null);

      try {
        const result = await fetchProviderModels({
          provider,
          apiKey: trimmedKey,
          baseUrl,
          signal,
        });

        if (signal?.aborted) {
          return;
        }

        if (!result.ok) {
          if (result.error) {
            setModelsFeedback(result.error);
          }
          return;
        }

        setFetchedModelsByProvider((previous) => ({
          ...previous,
          [provider]: result.models,
        }));
        setModelsFeedback(`${result.models.length} modelos disponibles.`);
      } finally {
        if (!signal?.aborted) {
          setIsLoadingModels(false);
        }
      }
    },
    [provider, apiKey, baseUrl],
  );

  useEffect(() => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      return;
    }
    if (provider === "openai_compatible" && !baseUrl.trim()) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadModels(controller.signal);
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [provider, apiKey, baseUrl, loadModels]);

  function handleProviderChange(nextProvider: AiProviderKind): void {
    setProvider(nextProvider);
    setModel("");
    const nextEffortOptions = getReasoningEffortOptionsForProvider(nextProvider);
    if (
      reasoningEffort &&
      !nextEffortOptions.some((option) => option.value === reasoningEffort)
    ) {
      setReasoningEffort("");
    }
    setForceCustomModel(false);
    setModelsFeedback(null);
    setErrorMessage(null);
  }

  function handleModelSelectChange(value: string): void {
    setErrorMessage(null);
    if (value === CUSTOM_MODEL_SENTINEL) {
      setForceCustomModel(true);
      if (isModelInList) {
        setModel("");
      }
      return;
    }
    setForceCustomModel(false);
    setModel(value);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const trimmedKey = apiKey.trim();
    const trimmedModel = model.trim();
    const trimmedBaseUrl = baseUrl.trim();

    if (!trimmedKey) {
      setErrorMessage("Ingresa tu API key.");
      return;
    }
    if (!trimmedModel) {
      setErrorMessage("Selecciona o escribe un modelo.");
      return;
    }
    if (provider === "openai_compatible" && !trimmedBaseUrl) {
      setErrorMessage("Ingresa la URL base para el proveedor compatible con OpenAI.");
      return;
    }

    let useWorkerProxy = provider === "anthropic" || provider === "openai";
    if (provider === "openai_compatible") {
      const parsedBase = URL.parse(trimmedBaseUrl);
      const isLoopback =
        parsedBase !== null &&
        ["127.0.0.1", "localhost", "[::1]", "::1"].includes(parsedBase.hostname.toLowerCase());
      if (
        !parsedBase ||
        parsedBase.username ||
        parsedBase.password ||
        !(parsedBase.protocol === "https:" || (parsedBase.protocol === "http:" && isLoopback))
      ) {
        setErrorMessage(
          "La URL base debe usar HTTPS (o HTTP solo en localhost / 127.0.0.1 para modelos locales como Ollama).",
        );
        return;
      }
      useWorkerProxy = false;
    }

    const nextConfig: AiProviderConfig = {
      provider,
      apiKey: trimmedKey,
      model: trimmedModel,
      ...(trimmedBaseUrl ? { baseUrl: trimmedBaseUrl } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {}),
      useWorkerProxy,
    };

    saveAiProviderConfig(nextConfig);
    setErrorMessage(null);
    onSaved?.(nextConfig);
  }

  function handleClear(): void {
    clearAiProviderConfig();
    setProvider("gemini");
    setModel("");
    setReasoningEffort("");
    setApiKey("");
    setBaseUrl("");
    setFetchedModelsByProvider({});
    setForceCustomModel(false);
    setErrorMessage(null);
    setModelsFeedback(null);
    onCleared?.();
  }

  const emptyPlaceholder = isLoadingModels
    ? "Cargando modelos disponibles..."
    : !hasApiKey
      ? "Ingresa tu API key para cargar los modelos"
      : availableModels.length > 0
        ? "Selecciona un modelo..."
        : "No se cargaron modelos";

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {errorMessage ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
          {errorMessage}
        </p>
      ) : null}

      <label className="block space-y-1 text-xs">
        <span className="font-medium text-[var(--text-secondary)]">Proveedor</span>
        <select
          aria-label="Proveedor"
          value={provider}
          onChange={(event) => {
            handleProviderChange(event.target.value as AiProviderKind);
          }}
          className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-base)] px-3 py-2 text-sm text-[var(--text-primary)]"
        >
          {AI_PROVIDER_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {AI_PROVIDER_CATALOG[kind].label}
            </option>
          ))}
        </select>
      </label>

      <div className="space-y-1 text-xs">
        <label
          htmlFor="ai-api-key-input"
          className="block font-medium text-[var(--text-secondary)]"
        >
          API Key
        </label>
        <div className="flex items-center gap-2">
          <input
            id="ai-api-key-input"
            type={showApiKey ? "text" : "password"}
            value={apiKey}
            onChange={(event) => {
              setApiKey(event.target.value);
            }}
            placeholder={catalogEntry.keyPlaceholder}
            className="min-w-0 flex-1 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-base)] px-3 py-2 text-sm text-[var(--text-primary)]"
          />
          <button
            type="button"
            aria-label={showApiKey ? "Ocultar API key" : "Mostrar API key"}
            onClick={() => {
              setShowApiKey((prev) => !prev);
            }}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {showApiKey ? (
              <EyeSlash aria-hidden="true" className="h-4 w-4" />
            ) : (
              <Eye aria-hidden="true" className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {provider === "openai_compatible" ? (
        <label className="block space-y-1 text-xs">
          <span className="font-medium text-[var(--text-secondary)]">URL base</span>
          <input
            type="url"
            value={baseUrl}
            onChange={(event) => {
              setBaseUrl(event.target.value);
            }}
            placeholder="https://api.tu-proveedor.com/v1"
            className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-base)] px-3 py-2 text-sm text-[var(--text-primary)]"
          />
        </label>
      ) : null}

      <div className="space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="ai-model-select" className="font-medium text-[var(--text-secondary)]">
            Modelo
          </label>
          <button
            type="button"
            disabled={!hasApiKey || isLoadingModels}
            onClick={() => {
              void loadModels();
            }}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold text-[var(--brand-secondary)] transition hover:bg-[var(--surface-elevated)] disabled:opacity-50"
          >
            <ArrowsClockwise
              aria-hidden="true"
              className={`h-3.5 w-3.5 ${isLoadingModels ? "animate-spin" : ""}`}
            />
            {isLoadingModels ? "Cargando..." : "Actualizar modelos"}
          </button>
        </div>

        <select
          id="ai-model-select"
          aria-label="Modelo"
          value={selectValue}
          disabled={!hasApiKey && !model}
          onChange={(event) => {
            handleModelSelectChange(event.target.value);
          }}
          className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-base)] px-3 py-2 text-sm text-[var(--text-primary)] disabled:opacity-60"
        >
          <option value="">{emptyPlaceholder}</option>
          {isSavedModelNotFetchedYet ? <option value={model}>{model}</option> : null}
          {availableModels.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
          {hasApiKey ? (
            <option value={CUSTOM_MODEL_SENTINEL}>Otro modelo (personalizado)...</option>
          ) : null}
        </select>

        {selectValue === CUSTOM_MODEL_SENTINEL ? (
          <input
            type="text"
            aria-label="ID de modelo personalizado"
            value={model}
            onChange={(event) => {
              setModel(event.target.value);
            }}
            placeholder="nombre-del-modelo"
            className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-base)] px-3 py-2 text-sm text-[var(--text-primary)]"
          />
        ) : null}

        {modelsFeedback ? (
          <p className="text-xs text-[var(--text-secondary)]">{modelsFeedback}</p>
        ) : null}
      </div>

      <label className="block space-y-1 text-xs">
        <span className="font-medium text-[var(--text-secondary)]">Nivel de esfuerzo</span>
        <select
          aria-label="Nivel de esfuerzo"
          value={reasoningEffort}
          onChange={(event) => {
            setReasoningEffort(event.target.value as AiReasoningEffort | "");
          }}
          className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-base)] px-3 py-2 text-sm text-[var(--text-primary)]"
        >
          <option value="">Por defecto del modelo</option>
          {effortOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-[var(--text-secondary)]">
          Controla la profundidad de razonamiento en modelos compatibles (ej. Gemini Helium, OpenAI o Anthropic).
        </p>
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--surface-border)]/70 pt-3">
        {savedConfig ? (
          <button
            type="button"
            onClick={handleClear}
            className="rounded-xl border border-[var(--surface-border)] px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
          >
            Borrar API key
          </button>
        ) : (
          <span />
        )}
        <button
          type="submit"
          className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
        >
          Guardar configuración
        </button>
      </div>
    </form>
  );
}
