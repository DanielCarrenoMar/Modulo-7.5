import type { AiProviderConfig } from "@modulo7/shared";
import { describe, expect, it, vi } from "vitest";
import { detectDateSignals, rankEvaluationCandidates } from "../../lib/ai/candidates.ts";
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

  it("prioritizes files by syllabus/cronograma filename, HTML syllabus with dates, and downloaded PDFs without scanning remote PDFs unless requested", async () => {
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
      syllabusHtml: "<p>Sílabo del curso. Evaluación diagnóstica: 2026-04-20.</p>",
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
    expect(candidates[candidates.length - 1]?.id).toBe("file-slides");

    const downloadedCandidate = candidates.find((c) => c.id === "pdf-downloaded");
    expect(downloadedCandidate?.hasDateSignals).toBe(true);
    expect(downloadedCandidate?.detectedDates.length).toBeGreaterThan(0);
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
});
