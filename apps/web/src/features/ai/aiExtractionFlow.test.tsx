import {
  mapCourseColorToIcsColor,
  type AiProviderConfig,
  type EvaluationCandidate,
  type LocalAiEvaluation,
  type StructuredExtractionResult,
} from "@modulo7/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { getStoredAiEvaluations } from "../../lib/storage/db.ts";
import { setStoredPat, setStoredPushPreferences } from "../../lib/storage/preferences.ts";
import { setupIcsDownloadCapture } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";
import { AiEvaluationExtractorModal } from "./AiEvaluationExtractorModal.tsx";

const sampleCandidates: EvaluationCandidate[] = [
  {
    id: "cand-plan",
    courseId: 101,
    title: "Plan de Evaluación 2026.pdf",
    source: "pdf",
    filename: "Plan de Evaluación 2026.pdf",
    textContent: "Parcial 1: 2026-05-12 (25%). Proyecto: 2026-06-10 (35%).",
    downloaded: true,
    priorityScore: 95,
    detectedDates: ["2026-05-12", "2026-06-10"],
    hasDateSignals: true,
  },
  {
    id: "cand-slides",
    courseId: 101,
    title: "Diapositivas Semana 1.pdf",
    source: "file",
    filename: "Diapositivas Semana 1.pdf",
    textContent: "Introducción al curso.",
    downloaded: true,
    priorityScore: 10,
    detectedDates: [],
    hasDateSignals: false,
  },
];

const sampleProviderConfig: AiProviderConfig = {
  provider: "openai",
  apiKey: "sk-byok-test",
  model: "gpt-4o-mini",
};

describe("Step 2 & Step 4 — AI extraction modal flow, local calendar save, direct .ics action, and optional Phase 3 sync", () => {
  it("sends only explicitly selected documents, lets user edit extracted fields, saves to IndexedDB, and triggers direct 'Agregar al calendario' with course color", async () => {
    const user = userEvent.setup();
    const capture = setupIcsDownloadCapture();
    const extractEvaluations = vi.fn<
      (
        config: AiProviderConfig,
        documents: Array<{ id: string; title: string; content: string }>,
      ) => Promise<StructuredExtractionResult>
    >(async () => ({
      ok: true,
      evaluations: [
        { title: "Parcial 1", date: "2026-05-12", weightPercent: 25, notes: "Temas 1-3" },
      ],
    }));

    try {
      const savedCallback = vi.fn<(items: LocalAiEvaluation[]) => void>();
      render(
        <AiEvaluationExtractorModal
          courseId={101}
          courseName="Ingeniería de Software II"
          courseColor="#2A7F62"
          candidates={sampleCandidates}
          providerConfig={sampleProviderConfig}
          extractEvaluations={extractEvaluations}
          onSaved={savedCallback}
        />,
      );

      // Step 2: explicitly select only the evaluation plan candidate
      const planCheckbox = screen.getByRole("checkbox", { name: /Plan de Evaluación 2026/i });
      if (!(planCheckbox as HTMLInputElement).checked) {
        await user.click(planCheckbox);
      }
      const slidesCheckbox = screen.getByRole("checkbox", { name: /Diapositivas Semana 1/i });
      if ((slidesCheckbox as HTMLInputElement).checked) {
        await user.click(slidesCheckbox);
      }

      await user.click(screen.getByRole("button", { name: /extraer/i }));

      await waitFor(() => {
        expect(extractEvaluations).toHaveBeenCalledTimes(1);
      });
      const sentDocs = extractEvaluations.mock.calls[0]?.[1] ?? [];
      expect(sentDocs.map((d) => d.id)).toEqual(["cand-plan"]);

      // Step 4: edit weightPercent in preview before saving
      const weightInput = await screen.findByDisplayValue("25");
      await user.clear(weightInput);
      await user.type(weightInput, "30");

      await user.click(screen.getByRole("button", { name: /guardar/i }));

      await waitFor(async () => {
        const stored = await getStoredAiEvaluations();
        expect(stored.length).toBeGreaterThan(0);
        expect(stored[0]?.weightPercent).toBe(30);
      });

      // Direct "Agregar al calendario" action generates temporary .ics with course color (no manual .ics export)
      expect(screen.queryByRole("button", { name: /exportar.*\.ics/i })).toBeNull();
      await user.click(screen.getByRole("button", { name: /agregar al calendario/i }));

      const exported = await capture.getDownloadedIcs();
      const expectedColor = mapCourseColorToIcsColor("#2A7F62");
      expect(expectedColor).not.toBeNull();
      expect(exported.content).toContain("Parcial 1");
      expect(exported.content).toContain("30%");
      expect(exported.content).toContain(`COLOR:${expectedColor}`);
    } finally {
      capture.restore();
    }
  });

  it("syncs saved AI evaluations to Phase 3 calendar feed when calendarFeedEnabled is active, and skips network sync when disabled", async () => {
    const user = userEvent.setup();
    setStoredPat("pat-ucab-valid-token-123");

    const syncedBodies: unknown[] = [];
    mswServer.use(
      http.put("*/calendar/events", async ({ request }) => {
        syncedBodies.push(await request.json());
        return HttpResponse.json({ ok: true });
      }),
    );

    const extractEvaluations = vi.fn<
      (
        config: AiProviderConfig,
        documents: Array<{ id: string; title: string; content: string }>,
      ) => Promise<StructuredExtractionResult>
    >(async () => ({
      ok: true,
      evaluations: [{ title: "Examen Final", date: "2026-06-20", weightPercent: 40 }],
    }));

    // 1. Calendar feed sync DISABLED -> should NOT call PUT /calendar/events
    setStoredPushPreferences({
      gradeNotificationsEnabled: false,
      remindersEnabled: false,
      reminderWindowsHours: [24],
      calendarFeedEnabled: false,
    });

    const firstRender = render(
      <AiEvaluationExtractorModal
        courseId={101}
        courseName="Ingeniería de Software II"
        candidates={[sampleCandidates[0]!]}
        providerConfig={sampleProviderConfig}
        extractEvaluations={extractEvaluations}
      />,
    );

    await user.click(screen.getByRole("button", { name: /extraer/i }));
    await screen.findByDisplayValue("Examen Final");
    await user.click(screen.getByRole("button", { name: /guardar/i }));
    expect(syncedBodies).toHaveLength(0);
    firstRender.unmount();

    // 2. Calendar feed sync ENABLED -> should automatically sync to PUT /calendar/events
    setStoredPushPreferences({
      gradeNotificationsEnabled: false,
      remindersEnabled: false,
      reminderWindowsHours: [24],
      calendarFeedEnabled: true,
    });

    render(
      <AiEvaluationExtractorModal
        courseId={101}
        courseName="Ingeniería de Software II"
        candidates={[sampleCandidates[0]!]}
        providerConfig={sampleProviderConfig}
        extractEvaluations={extractEvaluations}
      />,
    );

    await user.click(screen.getByRole("button", { name: /extraer/i }));
    await screen.findByDisplayValue("Examen Final");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() => {
      expect(syncedBodies).toHaveLength(1);
    });
  });
});
