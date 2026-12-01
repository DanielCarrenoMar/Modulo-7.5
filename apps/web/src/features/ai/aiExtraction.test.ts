import type { AiProviderConfig } from "@modulo7/shared";
import { describe, expect, it, vi } from "vitest";
import {
  detectDateSignals,
  extractDateContextWindows,
  rankEvaluationCandidates,
} from "../../lib/ai/candidates.ts";
import {
  clearAiProviderConfig,
  getStoredAiProviderConfig,
  saveAiProviderConfig,
} from "../../lib/ai/config.ts";
import { parseExtractedEvaluations } from "../../lib/ai/parser.ts";
import { requestAiEvaluationExtraction } from "../../lib/ai/providers.ts";

describe("BYOK AI provider config storage (local-only)", () => {
  it("stores, reads, and clears BYOK configs for all supported providers in localStorage", () => {
    const configs: AiProviderConfig[] = [
      { provider: "gemini", apiKey: "AIza-test-key", model: "gemini-2.0-flash" },
      { provider: "openrouter", apiKey: "sk-or-test", model: "openai/gpt-4o-mini" },
      { provider: "openai", apiKey: "sk-openai-test", model: "gpt-4o-mini" },
      {
        provider: "anthropic",
        apiKey: "sk-ant-test",
        model: "claude-3-5-sonnet-latest",
        useWorkerProxy: true,
      },
      {
        provider: "openai_compatible",
        apiKey: "sk-custom-test",
        model: "deepseek-chat",
        baseUrl: "https://custom-ai.example.com/v1",
        useWorkerProxy: true,
      },
    ];

    for (const config of configs) {
      saveAiProviderConfig(config);
      expect(getStoredAiProviderConfig()).toEqual(config);
    }

    clearAiProviderConfig();
    expect(getStoredAiProviderConfig()).toBeNull();
  });
});

describe("Step 1 — economic evaluation candidate detection with dates", () => {
  it("detects ISO, DD/MM/YYYY, and Spanish textual dates locally via regex", () => {
    const sample =
      "Parcial 1: 2026-05-12 (25%). Entrega proyecto: 28/05/2026. Examen final el 15 de junio.";
    const dates = detectDateSignals(sample);

    expect(dates.length).toBeGreaterThanOrEqual(3);
    expect(dates.some((d) => d.includes("2026-05-12"))).toBe(true);
    expect(dates.some((d) => d.includes("28/05/2026"))).toBe(true);
    expect(dates.some((d) => /15 de junio/i.test(d))).toBe(true);
  });

  it("supports DMY with / or -, optional spaces around separators, 2- or 4-digit years, hyphen-attached dates, and avoids false positives", () => {
    const sample =
      "EVALUADA-22/10/26, corte 24/09/2026, 24-09-26, 25-10-2026, 16 - 09 - 2026, 08 - 01 - 2027, ISO 2026-09-16. Ignorar 24/09-2026, periodo 202715, codigo SY0-701, nota 9.00.";
    const dates = detectDateSignals(sample);

    expect(dates).toEqual(
      expect.arrayContaining([
        "2026-09-16",
        "22/10/26",
        "24/09/2026",
        "24-09-26",
        "25-10-2026",
        "16 - 09 - 2026",
        "08 - 01 - 2027",
      ]),
    );
    expect(dates).not.toContain("24/09-2026");
    expect(dates).not.toContain("26-09-16");
    expect(dates).not.toContain("202715");
    expect(dates).not.toContain("SY0-701");
    expect(dates).not.toContain("9.00");
  });

  it("prioritizes files by cronograma filename, home page HTML with dates, and downloaded PDFs without scanning remote PDFs unless requested", async () => {
    const downloadedPdf = Reflect.construct(Blob, [
      ["%PDF-1.4"],
      { type: "application/pdf" },
    ]) as Blob;
    const remotePdf = Reflect.construct(Blob, [["%PDF-1.4"], { type: "application/pdf" }]) as Blob;

    const extractPdfText = vi.fn<(blob: Blob, fileId: string) => Promise<string>>(
      async (_blob, fileId) => {
        if (fileId === "pdf-downloaded") {
          return "Cronograma de evaluaciones: Parcial 1 el 10/05/2026 (30%)";
        }
        return "Taller extra 20/06/2026";
      },
    );

    const candidates = await rankEvaluationCandidates({
      courseId: 101,
      frontPageHtml: "<p>Inicio del curso. Evaluación diagnóstica: 2026-04-20.</p>",
      pages: [
        { id: "page-notes", title: "Bienvenida", html: "<p>Sin fechas importantes.</p>" },
        {
          id: "page-plan",
          title: "Plan de evaluación",
          html: "<p>Parcial 2: 18/05/2026 (25%)</p>",
        },
      ],
      files: [
        {
          id: "file-slides",
          filename: "Clase-01-Introduccion.pdf",
          downloaded: false,
          blob: remotePdf,
        },
        {
          id: "pdf-downloaded",
          filename: "Cronograma_2026.pdf",
          downloaded: true,
          blob: downloadedPdf,
        },
      ],
      extractPdfText,
    });

    expect(extractPdfText).toHaveBeenCalledTimes(1);
    expect(extractPdfText).toHaveBeenCalledWith(downloadedPdf, "pdf-downloaded");

    const topIds = candidates.slice(0, 3).map((c) => c.id);
    expect(topIds).toContain("pdf-downloaded");
    expect(topIds).toContain("page-plan");
    expect(topIds).toContain("front-page");
    expect(candidates[candidates.length - 1]?.id).toBe("file-slides");

    const downloadedCandidate = candidates.find((c) => c.id === "pdf-downloaded");
    const pagePlanCandidate = candidates.find((c) => c.id === "page-plan");
    expect(downloadedCandidate?.hasDateSignals).toBe(true);
    expect(downloadedCandidate?.detectedDates.length).toBeGreaterThan(0);
    expect(downloadedCandidate?.priorityScore).toBeGreaterThan(
      pagePlanCandidate?.priorityScore ?? 0,
    );
  });

  it("scans non-downloaded PDFs only when explicitly listed in scanOnDemandFileIds", async () => {
    const onDemandPdf = Reflect.construct(Blob, [
      ["%PDF-1.4"],
      { type: "application/pdf" },
    ]) as Blob;
    const extractPdfText = vi.fn<(blob: Blob, fileId: string) => Promise<string>>(
      async () => "Examen final: 2026-07-02 (40%)",
    );

    const candidates = await rankEvaluationCandidates({
      courseId: 101,
      files: [
        {
          id: "pdf-on-demand",
          filename: "Programa_Materia.pdf",
          downloaded: false,
          blob: onDemandPdf,
        },
      ],
      scanOnDemandFileIds: ["pdf-on-demand"],
      extractPdfText,
    });

    expect(extractPdfText).toHaveBeenCalledTimes(1);
    expect(candidates[0]?.hasDateSignals).toBe(true);
  });

  it("includes home tab frontPageHtml as a 'page' candidate and detects its date signals", async () => {
    const candidates = await rankEvaluationCandidates({
      courseId: 101,
      frontPageTitle: "Inicio del curso",
      frontPageHtml:
        "<section><p>Bienvenidos. Primer parcial: 14 de mayo de 2026 (25%).</p></section>",
      pages: [{ id: "page-misc", title: "Recursos", html: "<p>Enlaces generales.</p>" }],
    });

    const frontPageCandidate = candidates.find((c) => c.id === "front-page");
    expect(frontPageCandidate).toBeDefined();
    expect(frontPageCandidate?.source).toBe("page");
    expect(frontPageCandidate?.title).toBe("Inicio del curso");
    expect(frontPageCandidate?.hasDateSignals).toBe(true);
    expect(frontPageCandidate?.detectedDates).toContain("14 de mayo de 2026");
    expect(candidates[0]?.id).toBe("front-page");
  });

  it("falls back to publicDescription when frontPageHtml is missing or empty", async () => {
    const candidates = await rankEvaluationCandidates({
      courseId: 101,
      frontPageHtml: "   ",
      publicDescription: "Cronograma tentativo: entrega 2026-06-18 y examen 25/06/2026.",
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      id: "front-page",
      title: "Página de inicio",
      source: "page",
      hasDateSignals: true,
    });
    expect(candidates[0]?.detectedDates).toEqual(
      expect.arrayContaining(["2026-06-18", "25/06/2026"]),
    );
  });

  it("does not emit a front-page candidate when frontPageHtml and publicDescription are empty", async () => {
    const candidates = await rankEvaluationCandidates({
      courseId: 101,
      frontPageHtml: "<p>   </p>",
      publicDescription: "   ",
    });

    expect(candidates).toEqual([]);
  });
});

describe("Step 3 — multi-provider BYOK adapters and structured output validation", () => {
  it("builds provider-specific requests for Gemini, OpenAI, OpenRouter, Anthropic, and OpenAI-compatible", async () => {
    const validJson = JSON.stringify([
      { title: "Parcial 1", date: "2026-05-12", weightPercent: 25, notes: "Temas 1-3" },
    ]);

    const cases: Array<{
      config: AiProviderConfig;
      expectedUrlPattern: RegExp;
      upstreamBody: unknown;
      expectedAuthHeader?: { name: string; value: string };
    }> = [
      {
        config: { provider: "openai", apiKey: "sk-openai", model: "gpt-4o-mini" },
        expectedUrlPattern: /api\.openai\.com\/v1\/chat\/completions/,
        upstreamBody: { choices: [{ message: { content: validJson } }] },
        expectedAuthHeader: { name: "authorization", value: "Bearer sk-openai" },
      },
      {
        config: { provider: "openrouter", apiKey: "sk-or", model: "openai/gpt-4o-mini" },
        expectedUrlPattern: /openrouter\.ai\/api\/v1\/chat\/completions/,
        upstreamBody: { choices: [{ message: { content: validJson } }] },
        expectedAuthHeader: { name: "authorization", value: "Bearer sk-or" },
      },
      {
        config: { provider: "anthropic", apiKey: "sk-ant", model: "claude-3-5-sonnet-latest" },
        expectedUrlPattern: /api\.anthropic\.com\/v1\/messages/,
        upstreamBody: { content: [{ type: "text", text: validJson }] },
        expectedAuthHeader: { name: "x-api-key", value: "sk-ant" },
      },
      {
        config: { provider: "gemini", apiKey: "AIza-gem", model: "gemini-2.0-flash" },
        expectedUrlPattern: /generativelanguage\.googleapis\.com/,
        upstreamBody: {
          candidates: [{ content: { parts: [{ text: validJson }] } }],
        },
      },
      {
        config: {
          provider: "openai_compatible",
          apiKey: "sk-custom",
          model: "custom-model",
          baseUrl: "https://my-llm.example.com/v1",
        },
        expectedUrlPattern: /my-llm\.example\.com\/v1\/chat\/completions/,
        upstreamBody: { choices: [{ message: { content: validJson } }] },
        expectedAuthHeader: { name: "authorization", value: "Bearer sk-custom" },
      },
    ];

    for (const testCase of cases) {
      const fetchImpl = vi.fn<typeof fetch>(
        async () =>
          Reflect.construct(Response, [
            JSON.stringify(testCase.upstreamBody),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ]) as Response,
      );

      const result = await requestAiEvaluationExtraction(
        testCase.config,
        [{ id: "doc-1", title: "Plan", content: "Parcial 1: 2026-05-12 (25%)" }],
        { fetchImpl },
      );

      expect(result).toEqual({
        ok: true,
        evaluations: [
          { title: "Parcial 1", date: "2026-05-12", weightPercent: 25, notes: "Temas 1-3" },
        ],
      });

      const call = fetchImpl.mock.calls[0];
      expect(call).toBeDefined();
      const url = typeof call?.[0] === "string" ? call[0] : String(call?.[0]);
      expect(url).toMatch(testCase.expectedUrlPattern);

      const headers = Reflect.construct(Headers, [call?.[1]?.headers ?? {}]) as Headers;
      const actualHeaderValue = testCase.expectedAuthHeader
        ? headers.get(testCase.expectedAuthHeader.name)
        : null;
      expect(actualHeaderValue).toBe(testCase.expectedAuthHeader?.value ?? null);
    }
  });

  it("routes requests through Worker /ai/proxy when useWorkerProxy is enabled", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        Reflect.construct(Response, [
          JSON.stringify({
            content: [
              {
                type: "text",
                text: JSON.stringify([
                  { title: "Laboratorio", date: "2026-06-01", weightPercent: 15 },
                ]),
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ]) as Response,
    );

    const result = await requestAiEvaluationExtraction(
      {
        provider: "anthropic",
        apiKey: "sk-ant-proxy",
        model: "claude-3-5-sonnet-latest",
        useWorkerProxy: true,
      },
      [{ id: "doc-1", title: "Sílabo", content: "Laboratorio 1 junio 15%" }],
      { fetchImpl, workerBaseUrl: "https://worker.test" },
    );

    expect(result.ok).toBe(true);
    const call = fetchImpl.mock.calls[0];
    expect(String(call?.[0])).toBe("https://worker.test/ai/proxy");
  });

  it("parses valid JSON (including fenced markdown) and returns clear errors on malformed output", () => {
    const fenced = [
      "```json",
      JSON.stringify([
        { title: "Parcial 1", date: "2026-05-12", weightPercent: 25, notes: "Unidad 1" },
        { title: "Quiz sorpresa", date: "2026-05-20", weightPercent: null },
      ]),
      "```",
    ].join("\n");

    expect(parseExtractedEvaluations(fenced)).toEqual({
      ok: true,
      evaluations: [
        { title: "Parcial 1", date: "2026-05-12", weightPercent: 25, notes: "Unidad 1" },
        { title: "Quiz sorpresa", date: "2026-05-20", weightPercent: null },
      ],
    });

    const malformed = parseExtractedEvaluations("Lo siento, no pude generar JSON válido.");
    expect(malformed).toEqual({
      ok: false,
      error: expect.stringMatching(/.{5,}/),
    });

    const invalidShape = parseExtractedEvaluations(
      JSON.stringify([{ title: "", date: "fecha-invalida", weightPercent: 150 }]),
    );
    expect(invalidShape.ok).toBe(false);
  });

  it("extracts merged context windows around detected dates and falls back when no dates match", () => {
    const padding = "x ".repeat(60);
    const docText = [
      `BIENVENIDA_LEJANA ${padding}`,
      "Parcial 1 (20%) el 12/05/2026 en el aula.",
      `${padding} BIBLIOGRAFIA_LEJANA ${padding}`,
      "Proyecto Final 35% entrega 2026-06-20.",
      `${padding} REGLAMENTO_LEJANO`,
    ].join("\n");

    const windowed = extractDateContextWindows(docText, { radiusChars: 60 });
    expect(windowed).toContain("Parcial 1 (20%) el 12/05/2026");
    expect(windowed).toContain("Proyecto Final 35% entrega 2026-06-20.");
    expect(windowed).not.toContain("BIENVENIDA_LEJANA");
    expect(windowed).not.toContain("BIBLIOGRAFIA_LEJANA");
    expect(windowed).not.toContain("REGLAMENTO_LEJANO");

    const closeDates = "Inicio. Quiz 1 2026-05-10 (10%) y Quiz 2 2026-05-15 (10%). Fin.";
    const merged = extractDateContextWindows(closeDates, { radiusChars: 40 });
    expect(merged).toBe(closeDates);

    const noDates = "Solo contenido sin fechas explícitas.";
    expect(extractDateContextWindows(noDates)).toBe(noDates);
  });

  it("sends only date context windows to the AI provider instead of the full document", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        Reflect.construct(Response, [
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify([
                    { title: "Parcial 1", date: "2026-05-12", weightPercent: 25 },
                  ]),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ]) as Response,
    );

    const padding = "relleno ".repeat(50);
    const result = await requestAiEvaluationExtraction(
      { provider: "openai", apiKey: "sk-test", model: "gpt-4o-mini" },
      [
        {
          id: "doc-long",
          title: "Programa largo",
          content: `CONTENIDO_IRRELEVANTE_INICIO ${padding}\nParcial 1 (25%) fecha 2026-05-12\n${padding} CONTENIDO_IRRELEVANTE_FIN`,
        },
      ],
      { fetchImpl, referenceDate: new Date(2026, 4, 1) },
    );

    expect(result.ok).toBe(true);
    const sentBody = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body ?? "{}")) as {
      messages?: Array<{ role: string; content: string }>;
    };
    const userMessage = sentBody.messages?.find((m) => m.role === "user")?.content ?? "";
    expect(userMessage).toContain("Parcial 1 (25%) fecha 2026-05-12");
    expect(userMessage).not.toContain("CONTENIDO_IRRELEVANTE_INICIO");
    expect(userMessage).not.toContain("CONTENIDO_IRRELEVANTE_FIN");
  });

  it("filters out dates before today when sending context windows to the AI provider", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        Reflect.construct(Response, [
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify([
                    { title: "Examen Final", date: "2026-12-15", weightPercent: 40 },
                  ]),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ]) as Response,
    );

    const spacer = "separador ".repeat(50);
    const result = await requestAiEvaluationExtraction(
      { provider: "openai", apiKey: "sk-test", model: "gpt-4o-mini" },
      [
        {
          id: "doc-dates",
          title: "Cronograma",
          content: `Parcial pasado 2026-11-10 (20%)\n${spacer}\nExamen hoy 01/12/2026 (20%)\n${spacer}\nExamen futuro 15 de diciembre de 2026 (40%)`,
        },
      ],
      { fetchImpl, referenceDate: new Date(2026, 11, 1) },
    );

    expect(result.ok).toBe(true);
    const sentBody = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body ?? "{}")) as {
      messages?: Array<{ role: string; content: string }>;
    };
    const userMessage = sentBody.messages?.find((m) => m.role === "user")?.content ?? "";
    expect(userMessage).not.toContain("Parcial pasado 2026-11-10");
    expect(userMessage).toContain("Examen hoy 01/12/2026");
    expect(userMessage).toContain("Examen futuro 15 de diciembre de 2026");
  });

  it("uses UTC-4 when evaluating 'today' for prompt and context window filtering", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        Reflect.construct(Response, [
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify([
                    { title: "Quiz", date: "2026-12-01", weightPercent: 10 },
                  ]),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ]) as Response,
    );

    const spacer = "separador ".repeat(50);
    // 2026-12-02T02:00:00Z is 2026-12-01 22:00:00 in UTC-4
    await requestAiEvaluationExtraction(
      { provider: "openai", apiKey: "sk-test", model: "gpt-4o-mini" },
      [
        {
          id: "doc-tz",
          title: "Cronograma",
          content: `Pasado 2026-11-30\n${spacer}\nHoy UTC-4 2026-12-01\n${spacer}\nFuturo 2026-12-02`,
        },
      ],
      { fetchImpl, referenceDate: new Date("2026-12-02T02:00:00Z") },
    );

    const sentBody = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body ?? "{}")) as {
      messages?: Array<{ role: string; content: string }>;
    };
    const userMessage = sentBody.messages?.find((m) => m.role === "user")?.content ?? "";
    expect(userMessage).toContain("Fecha actual: 2026-12-01");
    expect(userMessage).not.toContain("Pasado 2026-11-30");
    expect(userMessage).toContain("Hoy UTC-4 2026-12-01");
    expect(userMessage).toContain("Futuro 2026-12-02");
  });
});
