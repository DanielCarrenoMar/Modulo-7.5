import {
  mapCourseColorToIcsColor,
  type AiProviderConfig,
  type EvaluationCandidate,
  type CustomCalendarEvent,
  type StructuredExtractionResult,
} from "@modulo7/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import * as candidatesLib from "../../lib/ai/candidates.ts";
import { clearAiProviderConfig, saveAiProviderConfig } from "../../lib/ai/config.ts";
import { getStoredCustomEvents } from "../../lib/storage/db.ts";
import { setStoredPat, setStoredPushPreferences } from "../../lib/storage/preferences.ts";
import { setupIcsDownloadCapture } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";
import { AiEvaluationExtractorModal } from "./AiEvaluationExtractorModal.tsx";
import { CalendarAiExtractorControl } from "./CalendarAiExtractorControl.tsx";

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
        options?: { courseName?: string },
      ) => Promise<StructuredExtractionResult>
    >(async () => ({
      ok: true,
      evaluations: [
        { title: "Parcial 1", date: "2026-05-12", weightPercent: 25, notes: "Temas 1-3" },
      ],
    }));

    try {
      const savedCallback = vi.fn<(items: CustomCalendarEvent[]) => void>();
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

      // Step 2: only documents with detected dates are shown; Plan de Evaluación is selected by default
      const planCheckbox = screen.getByRole("checkbox", { name: /Plan de Evaluación 2026/i });
      expect((planCheckbox as HTMLInputElement).checked).toBe(true);
      expect(screen.queryByRole("checkbox", { name: /Diapositivas Semana 1/i })).toBeNull();

      await user.click(screen.getByRole("button", { name: /extraer/i }));

      await waitFor(() => {
        expect(extractEvaluations).toHaveBeenCalledTimes(1);
      });
      const sentDocs = extractEvaluations.mock.calls[0]?.[1] ?? [];
      expect(sentDocs.map((d) => d.id)).toEqual(["cand-plan"]);
      expect(extractEvaluations.mock.calls[0]?.[2]).toEqual({
        courseName: "Ingeniería de Software II",
      });

      // Step 4: edit weightPercent and description textarea in preview before saving
      const weightInput = await screen.findByDisplayValue("25");
      await user.clear(weightInput);
      await user.type(weightInput, "30");
      const descriptionField = screen.getByLabelText("Descripción evaluación 1");
      expect(descriptionField.tagName).toBe("TEXTAREA");

      await user.click(screen.getByRole("button", { name: /guardar/i }));

      await waitFor(async () => {
        const stored = await getStoredCustomEvents();
        expect(stored.length).toBeGreaterThan(0);
        expect(stored[0]?.weightPercent).toBe(30);
        expect(stored[0]?.date).toBe("2026-05-12T00:00:00-04:00");
      });
      expect(screen.queryByText(/Evaluaciones guardadas localmente/i)).toBeNull();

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
        options?: { courseName?: string },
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

  it("selects by default only the single document with the most detected dates", () => {
    const candidatesWithMultipleDates: EvaluationCandidate[] = [
      {
        id: "cand-few",
        courseId: 101,
        title: "Aviso Parcial 1.pdf",
        source: "pdf",
        filename: "Aviso Parcial 1.pdf",
        textContent: "Parcial 1: 2026-05-12.",
        downloaded: true,
        priorityScore: 80,
        detectedDates: ["2026-05-12"],
        hasDateSignals: true,
      },
      {
        id: "cand-most",
        courseId: 101,
        title: "Cronograma Completo.pdf",
        source: "pdf",
        filename: "Cronograma Completo.pdf",
        textContent: "2026-05-12, 2026-06-01, 2026-06-20.",
        downloaded: true,
        priorityScore: 95,
        detectedDates: ["2026-05-12", "2026-06-01", "2026-06-20"],
        hasDateSignals: true,
      },
      {
        id: "cand-none",
        courseId: 101,
        title: "Bienvenida.html",
        source: "page",
        textContent: "Sin fechas.",
        downloaded: true,
        priorityScore: 20,
        detectedDates: [],
        hasDateSignals: false,
      },
    ];

    render(
      <AiEvaluationExtractorModal
        courseId={101}
        courseName="Ingeniería de Software II"
        candidates={candidatesWithMultipleDates}
        providerConfig={sampleProviderConfig}
        extractEvaluations={vi.fn<() => Promise<{ ok: true; evaluations: [] }>>()}
      />,
    );

    const fewCheckbox = screen.getByRole("checkbox", {
      name: /Aviso Parcial 1/i,
    }) as HTMLInputElement;
    const mostCheckbox = screen.getByRole("checkbox", {
      name: /Cronograma Completo/i,
    }) as HTMLInputElement;

    expect(fewCheckbox.checked).toBe(false);
    expect(mostCheckbox.checked).toBe(true);
    expect(screen.queryByRole("checkbox", { name: /Bienvenida/i })).toBeNull();
  });

  it("hides all files and shows an empty message when no dates are detected", () => {
    render(
      <AiEvaluationExtractorModal
        courseId={101}
        courseName="Ingeniería de Software II"
        candidates={[sampleCandidates[1]!]}
        providerConfig={sampleProviderConfig}
        extractEvaluations={vi.fn<() => Promise<{ ok: true; evaluations: [] }>>()}
      />,
    );

    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /extraer/i })).toBeNull();
    expect(
      screen.getByText(/No se detectaron fechas en los documentos disponibles de esta materia/i),
    ).toBeTruthy();
  });

  it("shows a missing-provider notice modal when clicking extract dates without an AI provider configured", async () => {
    const user = userEvent.setup();
    clearAiProviderConfig();

    render(
      <CalendarAiExtractorControl
        courses={[
          {
            id: 101,
            name: "Ingeniería de Software II",
            course_code: "ISW-2",
            is_favorite: true,
          },
        ]}
        courseColorById={{ 101: "#2A7F62" }}
        onEvaluationsSaved={vi.fn<() => void>()}
      />,
    );

    await user.click(screen.getByRole("button", { name: /extraer eventos de documentos/i }));
    expect(
      await screen.findByText(/se necesita configurar un proveedor de ia para continuar/i),
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /cerrar/i }));
    expect(
      screen.queryByText(/se necesita configurar un proveedor de ia para continuar/i),
    ).toBeNull();
  });

  it("does not re-run date search when closing and reopening the file selector modal for the same course", async () => {
    const user = userEvent.setup();
    saveAiProviderConfig(sampleProviderConfig);
    const rankSpy = vi
      .spyOn(candidatesLib, "rankEvaluationCandidates")
      .mockResolvedValue(sampleCandidates);

    try {
      render(
        <CalendarAiExtractorControl
          courses={[
            {
              id: 101,
              name: "Ingeniería de Software II",
              course_code: "ISW-2",
              is_favorite: true,
            },
          ]}
          courseColorById={{ 101: "#2A7F62" }}
          onEvaluationsSaved={vi.fn<() => void>()}
        />,
      );

      await user.click(screen.getByRole("button", { name: /extraer eventos de documentos/i }));
      await screen.findByRole("checkbox", { name: /Plan de Evaluación 2026/i });
      expect(rankSpy).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole("button", { name: /cerrar/i }));
      expect(screen.queryByRole("checkbox", { name: /Plan de Evaluación 2026/i })).toBeNull();

      await user.click(screen.getByRole("button", { name: /extraer eventos de documentos/i }));
      await screen.findByRole("checkbox", { name: /Plan de Evaluación 2026/i });
      expect(rankSpy).toHaveBeenCalledTimes(1);
    } finally {
      rankSpy.mockRestore();
      clearAiProviderConfig();
    }
  });

  it("preselects the document with the most dates per course across multiple courses and shows date counts", () => {
    const multiCourseCandidates: EvaluationCandidate[] = [
      {
        id: "c1-few",
        courseId: 101,
        title: "Aviso Corto.pdf",
        source: "pdf",
        filename: "Aviso Corto.pdf",
        textContent: "2026-05-12",
        downloaded: true,
        priorityScore: 70,
        detectedDates: ["2026-05-12"],
        hasDateSignals: true,
      },
      {
        id: "c1-most",
        courseId: 101,
        title: "Cronograma Software.pdf",
        source: "pdf",
        filename: "Cronograma Software.pdf",
        textContent: "2026-05-12, 2026-06-01, 2026-06-20",
        downloaded: true,
        priorityScore: 95,
        detectedDates: ["2026-05-12", "2026-06-01", "2026-06-20"],
        hasDateSignals: true,
      },
      {
        id: "c2-most",
        courseId: 202,
        title: "Plan Redes.pdf",
        source: "pdf",
        filename: "Plan Redes.pdf",
        textContent: "2026-05-18, 2026-06-15",
        downloaded: true,
        priorityScore: 90,
        detectedDates: ["2026-05-18", "2026-06-15"],
        hasDateSignals: true,
      },
      {
        id: "c2-few",
        courseId: 202,
        title: "Guía Lab.pdf",
        source: "pdf",
        filename: "Guía Lab.pdf",
        textContent: "2026-05-18",
        downloaded: true,
        priorityScore: 60,
        detectedDates: ["2026-05-18"],
        hasDateSignals: true,
      },
    ];

    render(
      <AiEvaluationExtractorModal
        courses={[
          { id: 101, name: "Ingeniería de Software II", course_code: "ISW-2", is_favorite: true },
          { id: 202, name: "Redes de Computadores", course_code: "RED-1", is_favorite: true },
        ]}
        courseColorById={{ 101: "#2A7F62", 202: "#1B77AD" }}
        candidates={multiCourseCandidates}
        providerConfig={sampleProviderConfig}
        extractEvaluations={vi.fn<() => Promise<{ ok: true; evaluations: [] }>>()}
      />,
    );

    expect(
      (screen.getByRole("checkbox", { name: /Cronograma Software/i }) as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (screen.getByRole("checkbox", { name: /Aviso Corto/i }) as HTMLInputElement).checked,
    ).toBe(false);
    expect(
      (screen.getByRole("checkbox", { name: /Plan Redes/i }) as HTMLInputElement).checked,
    ).toBe(true);
    expect((screen.getByRole("checkbox", { name: /Guía Lab/i }) as HTMLInputElement).checked).toBe(
      false,
    );

    expect(screen.getByText("3 fecha(s)")).toBeTruthy();
    expect(screen.getByText("2 fecha(s)")).toBeTruthy();
  });

  it("reads documents from all courses directly without a course selector step", async () => {
    const user = userEvent.setup();
    saveAiProviderConfig(sampleProviderConfig);
    const rankSpy = vi
      .spyOn(candidatesLib, "rankEvaluationCandidates")
      .mockImplementation(async (params) => [
        {
          id: `cand-${params.courseId}`,
          courseId: params.courseId,
          title: `Plan ${params.courseId}.pdf`,
          source: "pdf",
          filename: `Plan ${params.courseId}.pdf`,
          textContent: "2026-05-12",
          downloaded: true,
          priorityScore: 90,
          detectedDates: ["2026-05-12"],
          hasDateSignals: true,
        },
      ]);

    try {
      render(
        <CalendarAiExtractorControl
          courses={[
            { id: 101, name: "Ingeniería de Software II", course_code: "ISW-2", is_favorite: true },
            { id: 202, name: "Redes de Computadores", course_code: "RED-1", is_favorite: true },
          ]}
          courseColorById={{ 101: "#2A7F62", 202: "#1B77AD" }}
          onEvaluationsSaved={vi.fn<() => void>()}
        />,
      );

      await user.click(screen.getByRole("button", { name: /extraer eventos de documentos/i }));

      await screen.findByRole("checkbox", { name: /Plan 101/i });
      expect(screen.getByRole("checkbox", { name: /Plan 202/i })).toBeTruthy();
      expect(screen.queryByText(/Selecciona una materia/i)).toBeNull();
      expect(rankSpy).toHaveBeenCalledTimes(2);
    } finally {
      rankSpy.mockRestore();
      clearAiProviderConfig();
    }
  });

  it("shows an animated spinner and the current document being scanned while searching", async () => {
    const user = userEvent.setup();
    saveAiProviderConfig(sampleProviderConfig);
    let resolveScan!: (value: EvaluationCandidate[]) => void;
    const rankSpy = vi
      .spyOn(candidatesLib, "rankEvaluationCandidates")
      .mockImplementation((params) => {
        params.onProgress?.("Cronograma 2026.pdf");
        return new Promise<EvaluationCandidate[]>((resolve) => {
          resolveScan = resolve;
        });
      });

    try {
      render(
        <CalendarAiExtractorControl
          courses={[
            { id: 101, name: "Ingeniería de Software II", course_code: "ISW-2", is_favorite: true },
          ]}
          courseColorById={{ 101: "#2A7F62" }}
          onEvaluationsSaved={vi.fn<() => void>()}
        />,
      );

      await user.click(screen.getByRole("button", { name: /extraer eventos de documentos/i }));

      await screen.findByText(/Buscando documentos en tus materias/i);
      await screen.findByText(/Ingeniería de Software II — Cronograma 2026\.pdf/i);
      expect(document.querySelector(".animate-spin")).not.toBeNull();

      resolveScan(sampleCandidates);
      await screen.findByRole("checkbox", { name: /Plan de Evaluación 2026/i });
    } finally {
      rankSpy.mockRestore();
      clearAiProviderConfig();
    }
  });

  it("closes the modal without showing a confirmation banner when saving evaluations", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn<() => void>();
    const extractEvaluations = vi.fn<
      (
        config: AiProviderConfig,
        documents: Array<{ id: string; title: string; content: string }>,
        options?: { courseName?: string },
      ) => Promise<StructuredExtractionResult>
    >(async () => ({
      ok: true,
      evaluations: [{ title: "Parcial 1", date: "2026-12-15", weightPercent: 25 }],
    }));

    render(
      <AiEvaluationExtractorModal
        courseId={101}
        courseName="Ingeniería de Software II"
        candidates={[sampleCandidates[0]!]}
        providerConfig={sampleProviderConfig}
        extractEvaluations={extractEvaluations}
        onClose={onClose}
      />,
    );

    await user.click(screen.getByRole("button", { name: /extraer/i }));
    await screen.findByDisplayValue("Parcial 1");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText(/Evaluaciones guardadas localmente/i)).toBeNull();
  });
});
