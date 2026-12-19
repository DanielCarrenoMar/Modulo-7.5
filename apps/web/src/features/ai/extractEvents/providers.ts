import {
  getUtcMinus4DateParts,
  type AiProviderConfig,
  type AiProxyRequestPayload,
  type StructuredExtractionResult,
} from "@modulo7/shared";
import { getStoredPat } from "../../../lib/auth/canvasSession.ts";
import { extractDateContextWindows } from "./candidates.ts";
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
): string {
  const todayIso = formatUtcMinus4IsoDate(referenceDate);
  const sections = documents.map((doc, index) => {
    const focusedContent = extractDateContextWindows(doc.content, {
      minDate: referenceDate,
      radiusChars: 360,
    });
    return `--- Documento ${index + 1}: ${doc.title} (id: ${doc.id}) ---\n${focusedContent}`;
  });
  const courseLine = courseName?.trim()
    ? `Materia (NO incluir en el título): ${courseName.trim()}.\n`
    : "";
  return `Fecha actual: ${todayIso}.\n${courseLine}Extrae únicamente las evaluaciones y tareas con fecha igual o posterior a ${todayIso} de los siguientes documentos:\n\n${sections.join("\n\n")}`;
}

function resolveWorkerBaseUrl(explicitBaseUrl?: string): string {
  const configured = explicitBaseUrl ?? import.meta.env.VITE_WORKER_BASE_URL ?? "";
  return typeof configured === "string" ? configured.trim().replace(/\/+$/, "") : "";
}

function buildProviderRequestSpec(
  config: AiProviderConfig,
  documents: readonly AiExtractionDocument[],
  referenceDate: Date,
  courseName?: string,
): ProviderRequestSpec | { error: string } {
  const apiKey = config.apiKey.trim();
  const model = config.model.trim();
  if (!apiKey) {
    return { error: "Falta la clave API del proveedor de IA." };
  }
  if (!model) {
    return { error: "Falta especificar el modelo de IA." };
  }

  const userPrompt = buildUserPrompt(documents, referenceDate, courseName);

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
          messages: [
            { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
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
          messages: [
            { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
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
          messages: [
            { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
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
          system: EXTRACTION_SYSTEM_PROMPT,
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
              parts: [{ text: `${EXTRACTION_SYSTEM_PROMPT}\n\n${userPrompt}` }],
            },
          ],
          generationConfig: {
            temperature: 0.1,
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

export async function requestAiEvaluationExtraction(
  config: AiProviderConfig,
  documents: AiExtractionDocument[],
  options?: AiExtractionRequestOptions,
): Promise<StructuredExtractionResult> {
  if (documents.length === 0) {
    return { ok: false, error: "Selecciona al menos un documento para extraer evaluaciones." };
  }

  const referenceDate = options?.referenceDate ?? new Date();
  const spec = buildProviderRequestSpec(config, documents, referenceDate, options?.courseName);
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

    const parsed = parseExtractedEvaluations(rawText);
    if (!parsed.ok) {
      return parsed;
    }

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
      };
    });

    return { ok: true, evaluations: enrichedEvaluations };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error de red inesperado";
    return {
      ok: false,
      error: `Error al consultar el proveedor de IA: ${message}`,
    };
  }
}
