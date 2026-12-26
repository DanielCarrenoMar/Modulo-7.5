import {
  getUtcMinus4DateParts,
  type AiProviderConfig,
  type AiProxyRequestPayload,
  type ExtractedEvaluation,
  type StructuredExtractionResult,
} from "@modulo7/shared";
import { getStoredPat } from "../../../lib/auth/canvasSession.ts";
import { extractDateContextWindows } from "./candidates.ts";
import {
  extractEvaluationsDeterministically,
  type DeterministicEvaluation,
} from "./deterministic.ts";
import { parseExtractedEvaluations, sanitizeEvaluationTitle } from "./parser.ts";
import { extractWeightPercentForEvaluation } from "./weights.ts";

const LOOPBACK_AI_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export function isLoopbackAiUrl(rawUrl: string): boolean {
  const parsed = URL.parse(rawUrl.trim());
  if (!parsed) {
    return false;
  }
  return LOOPBACK_AI_HOSTS.has(parsed.hostname.toLowerCase());
}

export function isSafeAiBaseUrl(rawUrl: string): boolean {
  const parsed = URL.parse(rawUrl.trim());
  if (!parsed || parsed.username || parsed.password) {
    return false;
  }
  if (parsed.protocol === "https:") {
    return true;
  }
  return parsed.protocol === "http:" && LOOPBACK_AI_HOSTS.has(parsed.hostname.toLowerCase());
}

export interface AiExtractionDocument {
  id: string;
  title: string;
  content: string;
}

export interface AiExtractionRequestOptions {
  fetchImpl?: typeof fetch;
  workerBaseUrl?: string;
  referenceDate?: Date;
  courseName?: string;
  filterPastDates?: boolean;
  /** When true and AI is configured, enriches both title and description of all deterministically extracted evaluations. */
  enrichTitleAndDescription?: boolean;
}

interface ProviderRequestSpec {
  targetUrl: string;
  headers: Record<string, string>;
  body: unknown;
}

const EXTRACTION_SYSTEM_PROMPT = [
  "Eres un asistente académico que extrae evaluaciones, tareas y fechas clave de documentos de cursos.",
  "Responde ÚNICAMENTE con un arreglo JSON válido, sin texto adicional.",
  "Cada elemento debe tener: title (string no vacío), date (string ISO YYYY-MM-DD), y notes (string opcional).",
  "No incluyas porcentajes ni weightPercent (se extraen con un script aparte).",
  "Reglas para title: debe ser corto, claro e identificable (ej. 'Parcial 1', 'Quiz 2: Derivadas', 'Entrega 1: Modelo ER', 'Taller 3'). NUNCA menciones el nombre de la materia, código ni sección en el título.",
  "Reglas para notes: redacta una descripción concisa que incluya la semana si aparece en el documento (ej. 'Semana 6') y, si es una evaluación (parcial, examen, quiz, defensa, laboratorio), los temas o unidades que van para la evaluación; si es una tarea, entrega o proyecto, indica brevemente lo que se hará o entregará. No inventes semana ni temas que no estén en el texto.",
].join(" ");

function formatUtcMinus4IsoDate(date: Date): string {
  const { year, month, day } = getUtcMinus4DateParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function buildUserPrompt(
  documents: readonly AiExtractionDocument[],
  referenceDate: Date,
  courseName?: string,
  filterPastDates = true,
): string {
  const todayIso = formatUtcMinus4IsoDate(referenceDate);
  const sections = documents.map((doc, index) => {
    const focusedContent = extractDateContextWindows(doc.content, {
      ...(filterPastDates ? { minDate: referenceDate } : {}),
      radiusChars: 360,
    });
    return `--- Documento ${index + 1}: ${doc.title} (id: ${doc.id}) ---\n${focusedContent}`;
  });
  const courseLine = courseName?.trim()
    ? `Materia (NO incluir en el título): ${courseName.trim()}.\n`
    : "";
  const dateRule = filterPastDates
    ? `Extrae únicamente las evaluaciones y tareas con fecha igual o posterior a ${todayIso}`
    : "Extrae todas las evaluaciones y tareas (incluyendo fechas pasadas)";
  return `Fecha actual: ${todayIso}.\n${courseLine}${dateRule} de los siguientes documentos:\n\n${sections.join("\n\n")}`;
}

function resolveWorkerBaseUrl(explicitBaseUrl?: string): string {
  const configured = explicitBaseUrl ?? import.meta.env.VITE_WORKER_BASE_URL ?? "";
  return typeof configured === "string" ? configured.trim().replace(/\/+$/, "") : "";
}

const ENRICH_WEEK_DESCRIPTIONS_SYSTEM_PROMPT = [
  "Eres un asistente académico.",
  "Recibes evaluaciones cuya descripción actual es únicamente el número de semana, junto con los temas de esa semana (o semanas acumuladas).",
  'Responde ÚNICAMENTE con un arreglo JSON válido con el formato: [{"index": number, "description": string}].',
  "En 'description' resume brevemente qué se evalúa basándote solo en los temas dados (ej. 'Semana 2: Ética hacker, CTI, MITRE ATT&CK y operaciones de Red Team').",
  "No inventes temas que no estén en el texto, ni cambies fechas ni porcentajes.",
].join(" ");

const ENRICH_TITLES_AND_DESCRIPTIONS_SYSTEM_PROMPT = [
  "Eres un asistente académico.",
  "Recibes evaluaciones extraídas automáticamente de un documento académico junto con el contexto del documento.",
  "Tu objetivo es enriquecer el título ('title') y la descripción ('description') de cada evaluación para que sean claros, concisos y útiles en el calendario.",
  'Responde ÚNICAMENTE con un arreglo JSON válido con el formato: [{"index": number, "title": string, "description": string}].',
  "Reglas para 'title': corto, claro e identificable (ej. 'Parcial 1', 'Quiz 2: Derivadas', 'Entrega 1: Modelo ER', 'Taller 3'). NUNCA incluyas el nombre de la materia, código ni sección en el título.",
  "Reglas para 'description': redacta una descripción concisa que incluya la semana si aplica (ej. 'Semana 2: ...') y los temas, unidades o actividad a realizar según el contexto proporcionado.",
  "No inventes temas que no estén en el texto, ni cambies fechas ni porcentajes.",
].join(" ");

function buildProviderRequestSpecForPrompts(
  config: AiProviderConfig,
  systemPrompt: string,
  userPrompt: string,
): ProviderRequestSpec | { error: string } {
  const apiKey = config.apiKey.trim();
  const model = config.model.trim();
  if (!apiKey) {
    return { error: "Falta la clave API del proveedor de IA." };
  }
  if (!model) {
    return { error: "Falta especificar el modelo de IA." };
  }

  const effort = config.reasoningEffort;

  switch (config.provider) {
    case "openai":
      return {
        targetUrl: "https://api.openai.com/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: {
          model,
          temperature: 0.1,
          ...(effort ? { reasoning_effort: effort } : {}),
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        },
      };

    case "openrouter":
      return {
        targetUrl: "https://openrouter.ai/api/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: {
          model,
          temperature: 0.1,
          ...(effort ? { reasoning: { effort } } : {}),
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        },
      };

    case "openai_compatible": {
      const baseUrl = (config.baseUrl ?? "").trim().replace(/\/+$/, "");
      if (!baseUrl) {
        return { error: "Falta la URL base (baseUrl) para el proveedor compatible con OpenAI." };
      }
      if (!isSafeAiBaseUrl(baseUrl)) {
        return {
          error:
            "La URL base debe usar HTTPS (o HTTP únicamente en localhost / 127.0.0.1 para proveedores locales como Ollama).",
        };
      }
      const targetUrl = baseUrl.endsWith("/chat/completions")
        ? baseUrl
        : `${baseUrl}/chat/completions`;
      return {
        targetUrl,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: {
          model,
          temperature: 0.1,
          ...(effort ? { reasoning_effort: effort } : {}),
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        },
      };
    }

    case "anthropic":
      return {
        targetUrl: "https://api.anthropic.com/v1/messages",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: {
          model,
          max_tokens: 2048,
          ...(effort ? { output_config: { effort: effort === "minimal" ? "low" : effort } } : {}),
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        },
      };

    case "gemini":
      return {
        targetUrl: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: {
          contents: [
            {
              role: "user",
              parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            ...(effort ? { thinkingConfig: { thinkingLevel: effort } } : {}),
          },
        },
      };
  }
}

function extractResponseText(
  provider: AiProviderConfig["provider"],
  payload: unknown,
): string | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  if (provider === "anthropic") {
    const content = (payload as { content?: Array<{ type?: string; text?: string }> }).content;
    if (!Array.isArray(content)) {
      return null;
    }
    const textPart = content.find((part) => part?.type === "text" && typeof part.text === "string");
    return textPart?.text ?? null;
  }

  if (provider === "gemini") {
    const candidates = (
      payload as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      }
    ).candidates;
    const text = candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  }

  const choices = (payload as { choices?: Array<{ message?: { content?: string | null } }> })
    .choices;
  const content = choices?.[0]?.message?.content;
  return typeof content === "string" ? content : null;
}

async function executeAiPrompt(
  config: AiProviderConfig,
  systemPrompt: string,
  userPrompt: string,
  options?: Pick<AiExtractionRequestOptions, "fetchImpl" | "workerBaseUrl">,
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const spec = buildProviderRequestSpecForPrompts(config, systemPrompt, userPrompt);
  if ("error" in spec) {
    return { ok: false, error: spec.error };
  }

  const fetchImpl = options?.fetchImpl ?? fetch;

  try {
    let response: Response;
    if (config.useWorkerProxy && !isLoopbackAiUrl(spec.targetUrl)) {
      const workerBaseUrl = resolveWorkerBaseUrl(options?.workerBaseUrl);
      const proxyPayload: AiProxyRequestPayload = {
        provider: config.provider,
        targetUrl: spec.targetUrl,
        headers: spec.headers,
        body: spec.body,
      };
      const pat = getStoredPat();
      const proxyHeaders: Record<string, string> = {
        "Content-Type": "application/json",
        ...(pat ? { Authorization: `Bearer ${pat}` } : {}),
      };
      response = await fetchImpl(`${workerBaseUrl}/ai/proxy`, {
        method: "POST",
        headers: proxyHeaders,
        body: JSON.stringify(proxyPayload),
      });
    } else {
      response = await fetchImpl(spec.targetUrl, {
        method: "POST",
        headers: spec.headers,
        body: JSON.stringify(spec.body),
      });
    }

    if (!response.ok) {
      return {
        ok: false,
        error: `El proveedor de IA respondió con estado ${response.status}.`,
      };
    }

    const payload = (await response.json()) as unknown;
    const rawText = extractResponseText(config.provider, payload);
    if (rawText === null) {
      return {
        ok: false,
        error: "No se pudo leer el contenido de respuesta del proveedor de IA.",
      };
    }

    return { ok: true, text: rawText };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error de red inesperado";
    return {
      ok: false,
      error: `Error al consultar el proveedor de IA: ${message}`,
    };
  }
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  return match && typeof match[1] === "string" ? match[1].trim() : trimmed;
}

/**
 * Replaces descriptions ONLY for evaluations whose deterministic description
 * was just the week number (hasWeekOnlyDescription === true) using weekTopics.
 * Degrades gracefully by returning the original evaluations on any AI failure.
 */
export async function enrichWeekOnlyDescriptionsWithAi(
  config: AiProviderConfig,
  evaluations: readonly DeterministicEvaluation[],
  options?: Pick<AiExtractionRequestOptions, "fetchImpl" | "workerBaseUrl" | "courseName">,
): Promise<ExtractedEvaluation[]> {
  const pending = evaluations
    .map((evaluation, index) => ({ evaluation, index }))
    .filter(
      (entry) =>
        entry.evaluation.hasWeekOnlyDescription && Boolean(entry.evaluation.weekTopics?.trim()),
    );

  if (pending.length === 0) {
    return evaluations.map(({ title, date, weightPercent, notes, fileOrigin }) => ({
      title,
      date,
      weightPercent,
      ...(notes ? { notes } : {}),
      ...(fileOrigin !== undefined ? { fileOrigin } : {}),
    }));
  }

  const courseLine = options?.courseName?.trim() ? `Materia: ${options.courseName.trim()}.\n` : "";
  const itemsPayload = pending.map(({ evaluation, index }) => ({
    index,
    title: evaluation.title,
    date: evaluation.date,
    week: evaluation.week ?? null,
    currentDescription: evaluation.notes ?? "",
    weekTopics: evaluation.weekTopics ?? "",
  }));

  const userPrompt = `${courseLine}Genera una descripción concisa de qué se evalúa para cada uno de estos elementos:\n${JSON.stringify(itemsPayload, null, 2)}`;

  const aiResult = await executeAiPrompt(
    config,
    ENRICH_WEEK_DESCRIPTIONS_SYSTEM_PROMPT,
    userPrompt,
    options,
  );

  const descriptionByIndex = new Map<number, string>();
  if (aiResult.ok) {
    try {
      const parsed = JSON.parse(stripJsonFence(aiResult.text)) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            item &&
            typeof item === "object" &&
            typeof (item as { index?: unknown }).index === "number" &&
            typeof (item as { description?: unknown }).description === "string"
          ) {
            const cleaned = (item as { description: string }).description.trim();
            if (cleaned.length > 0) {
              descriptionByIndex.set((item as { index: number }).index, cleaned);
            }
          }
        }
      }
    } catch {
      // Gracefully keep deterministic week-only descriptions
    }
  }

  return evaluations.map((evaluation, index) => {
    const replacement = descriptionByIndex.get(index);
    const notes = replacement ?? evaluation.notes;
    return {
      title: evaluation.title,
      date: evaluation.date,
      weightPercent: evaluation.weightPercent,
      ...(notes ? { notes } : {}),
      ...(evaluation.fileOrigin !== undefined ? { fileOrigin: evaluation.fileOrigin } : {}),
    };
  });
}

/**
 * Enriches BOTH title and description for deterministically extracted evaluations
 * using the configured AI provider, preserving exact dates and weight percentages.
 * Degrades gracefully to deterministic titles/descriptions on any AI failure.
 */
export async function enrichTitlesAndDescriptionsWithAi(
  config: AiProviderConfig,
  evaluations: readonly DeterministicEvaluation[],
  documents: readonly AiExtractionDocument[],
  options?: Pick<
    AiExtractionRequestOptions,
    "fetchImpl" | "workerBaseUrl" | "courseName" | "referenceDate" | "filterPastDates"
  >,
): Promise<ExtractedEvaluation[]> {
  if (evaluations.length === 0) {
    return [];
  }

  const referenceDate = options?.referenceDate ?? new Date();
  const filterPastDates = options?.filterPastDates ?? FILTER_PAST_EVALUATIONS;
  const courseLine = options?.courseName?.trim()
    ? `Materia (NO incluir en el título): ${options.courseName.trim()}.\n`
    : "";

  const itemsPayload = evaluations.map((evaluation, index) => ({
    index,
    currentTitle: evaluation.title,
    date: evaluation.date,
    week: evaluation.week ?? null,
    currentDescription: evaluation.notes ?? "",
    ...(evaluation.weekTopics ? { weekTopics: evaluation.weekTopics } : {}),
  }));

  const contextSections = documents
    .map((doc) => {
      const focused = extractDateContextWindows(doc.content, {
        ...(filterPastDates ? { minDate: referenceDate } : {}),
        radiusChars: 240,
      }).trim();
      return focused ? `--- ${doc.title} ---\n${focused}` : "";
    })
    .filter((section) => section.length > 0);

  const contextBlock =
    contextSections.length > 0
      ? `\n\nContexto relevante del documento:\n${contextSections.join("\n\n")}`
      : "";

  const userPrompt = `${courseLine}Mejora el título y la descripción de estas evaluaciones:\n${JSON.stringify(itemsPayload, null, 2)}${contextBlock}`;

  const aiResult = await executeAiPrompt(
    config,
    ENRICH_TITLES_AND_DESCRIPTIONS_SYSTEM_PROMPT,
    userPrompt,
    options,
  );

  const enrichedByIndex = new Map<number, { title?: string; description?: string }>();
  if (aiResult.ok) {
    try {
      const parsed = JSON.parse(stripJsonFence(aiResult.text)) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            item &&
            typeof item === "object" &&
            typeof (item as { index?: unknown }).index === "number"
          ) {
            const rawTitle = (item as { title?: unknown }).title;
            const rawDescription = (item as { description?: unknown }).description;
            const cleanedTitle = typeof rawTitle === "string" ? rawTitle.trim() : "";
            const cleanedDescription =
              typeof rawDescription === "string" ? rawDescription.trim() : "";
            enrichedByIndex.set((item as { index: number }).index, {
              ...(cleanedTitle.length > 0 ? { title: cleanedTitle } : {}),
              ...(cleanedDescription.length > 0 ? { description: cleanedDescription } : {}),
            });
          }
        }
      }
    } catch {
      // Gracefully keep deterministic titles and descriptions
    }
  }

  return evaluations.map((evaluation, index) => {
    const replacement = enrichedByIndex.get(index);
    const sanitizedTitle = replacement?.title
      ? sanitizeEvaluationTitle(replacement.title, options?.courseName)
      : evaluation.title;
    const title = sanitizedTitle.trim().length > 0 ? sanitizedTitle : evaluation.title;
    const notes = replacement?.description ?? evaluation.notes;
    return {
      title,
      date: evaluation.date,
      weightPercent: evaluation.weightPercent,
      ...(notes ? { notes } : {}),
      ...(evaluation.fileOrigin !== undefined ? { fileOrigin: evaluation.fileOrigin } : {}),
    };
  });
}

/**
 * Single toggle controlling whether evaluations earlier than today are filtered out
 * in both deterministic (no-AI) and AI extraction flows.
 */
export const FILTER_PAST_EVALUATIONS = true;

export const NO_FUTURE_EVALUATIONS_ERROR =
  "Las evaluaciones encontradas en los documentos seleccionados ya pasaron (son anteriores a la fecha de hoy).";

/**
 * Two-phase extraction entry point:
 * 1) Deterministic extraction without AI.
 * 2) If AI is configured: enrich week-only descriptions (default) or all titles & descriptions
 *    when `enrichTitleAndDescription` is true; or fall back to full AI extraction if 0 found.
 */
export async function extractEvaluationsWithOptionalAi(
  config: AiProviderConfig | null,
  documents: AiExtractionDocument[],
  options?: AiExtractionRequestOptions,
): Promise<StructuredExtractionResult> {
  if (documents.length === 0) {
    return { ok: false, error: "Selecciona al menos un documento para extraer evaluaciones." };
  }

  const referenceDate = options?.referenceDate ?? new Date();
  const filterPastDates = options?.filterPastDates ?? FILTER_PAST_EVALUATIONS;
  const baseDeterministicOptions = {
    ...(options?.courseName ? { courseName: options.courseName } : {}),
    referenceDate,
  };
  const deterministic = extractEvaluationsDeterministically(documents, {
    ...baseDeterministicOptions,
    ...(filterPastDates ? { minDate: referenceDate } : {}),
  });

  if (deterministic.length > 0) {
    if (config) {
      const enriched = options?.enrichTitleAndDescription
        ? await enrichTitlesAndDescriptionsWithAi(config, deterministic, documents, options)
        : await enrichWeekOnlyDescriptionsWithAi(config, deterministic, options);
      return { ok: true, evaluations: enriched };
    }
    return {
      ok: true,
      evaluations: deterministic.map(({ title, date, weightPercent, notes, fileOrigin }) => ({
        title,
        date,
        weightPercent,
        ...(notes ? { notes } : {}),
        ...(fileOrigin !== undefined ? { fileOrigin } : {}),
      })),
    };
  }

  if (filterPastDates) {
    const unfiltered = extractEvaluationsDeterministically(documents, baseDeterministicOptions);
    if (unfiltered.length > 0) {
      return {
        ok: false,
        error: NO_FUTURE_EVALUATIONS_ERROR,
      };
    }
  }

  if (config) {
    return requestAiEvaluationExtraction(config, documents, {
      ...options,
      filterPastDates,
    });
  }

  return {
    ok: false,
    error:
      "No se encontraron evaluaciones con fecha y ponderación en los documentos seleccionados. Configura un proveedor de IA si deseas analizar documentos con formato libre.",
  };
}

export async function requestAiEvaluationExtraction(
  config: AiProviderConfig,
  documents: AiExtractionDocument[],
  options?: AiExtractionRequestOptions,
): Promise<StructuredExtractionResult> {
  if (documents.length === 0) {
    return { ok: false, error: "Selecciona al menos un documento para extraer evaluaciones." };
  }

  const referenceDate = options?.referenceDate ?? new Date();
  const filterPastDates = options?.filterPastDates ?? FILTER_PAST_EVALUATIONS;
  const userPrompt = buildUserPrompt(
    documents,
    referenceDate,
    options?.courseName,
    filterPastDates,
  );
  const aiResult = await executeAiPrompt(config, EXTRACTION_SYSTEM_PROMPT, userPrompt, options);
  if (!aiResult.ok) {
    return aiResult;
  }

  const parsed = parseExtractedEvaluations(aiResult.text);
  if (!parsed.ok) {
    return parsed;
  }

  const fallbackFileOrigin =
    documents.map((doc) => doc.id.trim() || doc.title.trim()).find((id) => id.length > 0) ?? null;

  const enrichedEvaluations = parsed.evaluations.map((evaluation) => {
    const sanitizedTitle = sanitizeEvaluationTitle(evaluation.title, options?.courseName);
    const weightPercent = extractWeightPercentForEvaluation(
      documents,
      { title: sanitizedTitle, date: evaluation.date },
      referenceDate,
    );
    return {
      ...evaluation,
      title: sanitizedTitle,
      weightPercent,
      fileOrigin: evaluation.fileOrigin ?? fallbackFileOrigin,
    };
  });

  return { ok: true, evaluations: enrichedEvaluations };
}
