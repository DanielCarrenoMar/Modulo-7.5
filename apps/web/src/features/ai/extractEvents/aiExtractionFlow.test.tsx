import {
  type AiProviderConfig,
  type EvaluationCandidate,
  type CustomCalendarEvent,
  type StructuredExtractionResult,
} from "@modulo7/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";

function renderWithQueryClient(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import * as candidatesLib from "./candidates.ts";
import { clearAiProviderConfig, saveAiProviderConfig } from "../../../lib/domain/aiConfig.ts";
import { getStoredCustomEvents, saveCustomEvents } from "../../../lib/sync/db.ts";
import { setStoredPat } from "../../../lib/auth/canvasSession.ts";
import {
  setStoredOfflineSyncEnabled,
  setStoredPushPreferences,
  setStoredServerSyncEnabled,
} from "../../../lib/ui/preferences/preferencesStore.ts";
import { clearToasts } from "../../../lib/ui/toast/toastStore.ts";
import { ToastViewport } from "../../../component/toast/ToastViewport.tsx";
import { setupIcsDownloadCapture } from "../../../test/helpers.ts";
import { mswServer } from "../../../test/msw.ts";
import { AiEvaluationExtractorModal } from "./AiEvaluationExtractorModal.tsx";
import { clearCourseEvalAssociations } from "./autoExtractStore.ts";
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
        config: AiProviderConfig | null,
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
      renderWithQueryClient(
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

      await user.click(screen.getByRole("button", { name: /^extraer$/i }));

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
      screen.getByLabelText("Descripción evaluación 1");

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
      expect(exported.content).toContain("Parcial 1");
      expect(exported.content).toContain("30%");
      expect(exported.content).toContain("COLOR:seagreen");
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
        config: AiProviderConfig | null,
        documents: Array<{ id: string; title: string; content: string }>,
        options?: { courseName?: string },
      ) => Promise<StructuredExtractionResult>
    >(async () => ({
      ok: true,
      evaluations: [{ title: "Examen Final", date: "2026-06-20", weightPercent: 40 }],
    }));

    // 1. Calendar feed sync AND server sync DISABLED -> should NOT call PUT /calendar/events
    setStoredServerSyncEnabled(false);
    setStoredPushPreferences({
      gradeNotificationsEnabled: false,
      remindersEnabled: false,
      reminderWindowsHours: [24],
      calendarFeedEnabled: false,
    });

    const firstRender = renderWithQueryClient(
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

    renderWithQueryClient(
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

    renderWithQueryClient(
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
    renderWithQueryClient(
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

  it("auto-extracts on mount (Option 3) and opens a single modal listing all courses with their associated document", async () => {
    const user = userEvent.setup();
    clearAiProviderConfig();
    clearCourseEvalAssociations();
    const onEvaluationsSaved = vi.fn<() => void>();
    const rankSpy = vi.spyOn(candidatesLib, "rankEvaluationCandidates").mockResolvedValue([
      {
        id: "file-10",
        courseId: 101,
        title: "Plan_Clase_Bolsillo_17088.pdf",
        source: "pdf",
        filename: "Plan_Clase_Bolsillo_17088.pdf",
        textContent: `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    02         9.00    1.80   15/01/2027   Resolución de problemas.`,
        downloaded: true,
        priorityScore: 95,
        detectedDates: ["15/01/2027"],
        hasDateSignals: true,
      },
      {
        id: "file-20",
        courseId: 101,
        title: "Plan_Actualizado_17088.pdf",
        source: "pdf",
        filename: "Plan_Actualizado_17088.pdf",
        textContent: `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    05        20.00    4.00   02/02/2027   Parcial actualizado.`,
        downloaded: true,
        priorityScore: 90,
        detectedDates: ["02/02/2027"],
        hasDateSignals: true,
      },
    ]);

    try {
      renderWithQueryClient(
        <CalendarAiExtractorControl
          courses={[
            {
              id: 101,
              name: "Ciberseguridad Ofensiva",
              course_code: "17088",
              is_favorite: true,
            },
          ]}
          courseColorById={{ 101: "#2A7F62" }}
          onEvaluationsSaved={onEvaluationsSaved}
        />,
      );

      // Background extraction runs automatically without opening any modal
      await waitFor(() => {
        expect(onEvaluationsSaved).toHaveBeenCalled();
      });

      const storedAfterAuto = await getStoredCustomEvents();
      expect(storedAfterAuto.some((ev) => ev.fileOrigin === "file-10")).toBe(true);

      // Clicking "Eventos extraídos" opens the single management modal directly
      await user.click(screen.getByRole("button", { name: /eventos extraídos/i }));
      expect(await screen.findByText("Ciberseguridad Ofensiva")).toBeInTheDocument();
      expect(
        screen.getByText(/Plan_Clase_Bolsillo_17088\.pdf \(1 evaluación\)/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Seleccionar materias/i)).toBeNull();

      // Changing the document prompts to delete or keep previous extracted events
      const select = screen.getByLabelText(
        /Documento de evaluaciones para Ciberseguridad Ofensiva/i,
      );
      await user.selectOptions(select, "file-20");

      expect(await screen.findByText(/¿Qué deseas hacer con ellas\?/i)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /eliminar anteriores/i }));

      await waitFor(async () => {
        const storedAfterSwitch = await getStoredCustomEvents();
        expect(storedAfterSwitch.some((ev) => ev.fileOrigin === "file-10")).toBe(false);
        expect(storedAfterSwitch.some((ev) => ev.fileOrigin === "file-20")).toBe(true);
      });
    } finally {
      rankSpy.mockRestore();
      clearCourseEvalAssociations();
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

    renderWithQueryClient(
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

  it("lets the user keep previous extracted events when switching a course document", async () => {
    const user = userEvent.setup();
    clearAiProviderConfig();
    clearCourseEvalAssociations();
    const rankSpy = vi.spyOn(candidatesLib, "rankEvaluationCandidates").mockResolvedValue([
      {
        id: "file-a",
        courseId: 202,
        title: "Plan_A.pdf",
        source: "pdf",
        filename: "Plan_A.pdf",
        textContent: `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    02        10.00    2.00   15/01/2027   Quiz inicial.`,
        downloaded: true,
        priorityScore: 95,
        detectedDates: ["15/01/2027"],
        hasDateSignals: true,
      },
      {
        id: "file-b",
        courseId: 202,
        title: "Plan_B.pdf",
        source: "pdf",
        filename: "Plan_B.pdf",
        textContent: `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    06        15.00    3.00   10/02/2027   Taller complementario.`,
        downloaded: true,
        priorityScore: 90,
        detectedDates: ["10/02/2027"],
        hasDateSignals: true,
      },
    ]);

    try {
      renderWithQueryClient(
        <CalendarAiExtractorControl
          courses={[
            { id: 202, name: "Redes de Computadores", course_code: "RED-1", is_favorite: true },
          ]}
          courseColorById={{ 202: "#1B77AD" }}
          onEvaluationsSaved={vi.fn<() => void>()}
        />,
      );

      await waitFor(async () => {
        const stored = await getStoredCustomEvents();
        expect(stored.some((ev) => ev.fileOrigin === "file-a")).toBe(true);
      });

      await user.click(screen.getByRole("button", { name: /eventos extraídos/i }));
      const select = await screen.findByLabelText(
        /Documento de evaluaciones para Redes de Computadores/i,
      );
      await user.selectOptions(select, "file-b");
      await user.click(await screen.findByRole("button", { name: /conservar anteriores/i }));

      await waitFor(async () => {
        const stored = await getStoredCustomEvents();
        expect(stored.some((ev) => ev.fileOrigin === "file-a")).toBe(true);
        expect(stored.some((ev) => ev.fileOrigin === "file-b")).toBe(true);
      });
    } finally {
      rankSpy.mockRestore();
      clearCourseEvalAssociations();
      clearAiProviderConfig();
    }
  });

  it("closes the modal without showing a confirmation banner when saving evaluations", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn<() => void>();
    const extractEvaluations = vi.fn<
      (
        config: AiProviderConfig | null,
        documents: Array<{ id: string; title: string; content: string }>,
        options?: { courseName?: string },
      ) => Promise<StructuredExtractionResult>
    >(async () => ({
      ok: true,
      evaluations: [{ title: "Parcial 1", date: "2026-12-15", weightPercent: 25 }],
    }));

    renderWithQueryClient(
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

  it("shows an info toast recommending local sync when offline sync is disabled and user clicks Eventos extraídos", async () => {
    const user = userEvent.setup();
    clearToasts();
    saveAiProviderConfig(sampleProviderConfig);
    setStoredOfflineSyncEnabled(false);

    try {
      renderWithQueryClient(
        <>
          <ToastViewport />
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
          />
        </>,
      );

      await user.click(screen.getByRole("button", { name: /eventos extraídos/i }));

      expect(
        await screen.findByText(/solo se tienen en cuenta documentos guardados localmente/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/activar la sincronización local/i)).toBeInTheDocument();
    } finally {
      clearToasts();
      setStoredOfflineSyncEnabled(true);
      clearAiProviderConfig();
    }
  });

  it("renders extracted events inside BottomSheetDialog with sequential per-course loading, no selector heading, and a rescan-all button", async () => {
    const user = userEvent.setup();
    clearAiProviderConfig();
    clearCourseEvalAssociations();
    setStoredOfflineSyncEnabled(false);

    let resolveCourse1!: (value: EvaluationCandidate[]) => void;
    let resolveCourse2!: (value: EvaluationCandidate[]) => void;
    const callOrder: number[] = [];

    const rankSpy = vi
      .spyOn(candidatesLib, "rankEvaluationCandidates")
      .mockImplementation(async (input) => {
        callOrder.push(input.courseId);
        if (input.courseId === 101) {
          return await new Promise<EvaluationCandidate[]>((resolve) => {
            resolveCourse1 = resolve;
          });
        }
        return await new Promise<EvaluationCandidate[]>((resolve) => {
          resolveCourse2 = resolve;
        });
      });

    try {
      renderWithQueryClient(
        <CalendarAiExtractorControl
          courses={[
            { id: 101, name: "Materia Uno", course_code: "M1", is_favorite: true },
            { id: 202, name: "Materia Dos", course_code: "M2", is_favorite: true },
          ]}
          courseColorById={{ 101: "#2A7F62", 202: "#1B77AD" }}
          onEvaluationsSaved={vi.fn<() => void>()}
        />,
      );

      await user.click(screen.getByRole("button", { name: /eventos extraídos/i }));

      // Uses BottomSheetDialog, shows "Volver a reescanear todo", and omits old general loader & selector heading
      expect(await screen.findByTestId("bottom-sheet-panel")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /reescanear todo/i })).toBeInTheDocument();
      expect(screen.queryByText(/Actualizando documentos locales/i)).toBeNull();
      expect(screen.queryByText(/^Documento de evaluaciones$/i)).toBeNull();

      // Sequential load: course 101 starts first, course 202 has NOT started yet
      await waitFor(() => {
        expect(callOrder).toEqual([101]);
      });
      expect(screen.getByTestId("course-selector-loading-101")).toBeInTheDocument();
      expect(screen.getByTestId("course-selector-loading-202")).toBeInTheDocument();

      // Resolving course 101 shows its document immediately and starts course 202
      resolveCourse1([
        {
          id: "file-c1",
          courseId: 101,
          title: "Plan_Materia_Uno.pdf",
          source: "pdf",
          filename: "Plan_Materia_Uno.pdf",
          textContent: "15/01/2027",
          downloaded: true,
          priorityScore: 90,
          detectedDates: ["15/01/2027"],
          hasDateSignals: true,
        },
      ]);

      await waitFor(() => {
        expect(screen.queryByTestId("course-selector-loading-101")).toBeNull();
        expect(callOrder).toEqual([101, 202]);
      });
      expect(screen.getByRole("option", { name: /Plan_Materia_Uno\.pdf/i })).toBeInTheDocument();
      expect(screen.getByTestId("course-selector-loading-202")).toBeInTheDocument();

      resolveCourse2([
        {
          id: "file-c2",
          courseId: 202,
          title: "Plan_Materia_Dos.pdf",
          source: "pdf",
          filename: "Plan_Materia_Dos.pdf",
          textContent: "20/01/2027",
          downloaded: true,
          priorityScore: 90,
          detectedDates: ["20/01/2027"],
          hasDateSignals: true,
        },
      ]);

      await waitFor(() => {
        expect(screen.queryByTestId("course-selector-loading-202")).toBeNull();
      });
      expect(screen.getByRole("option", { name: /Plan_Materia_Dos\.pdf/i })).toBeInTheDocument();
    } finally {
      rankSpy.mockRestore();
      setStoredOfflineSyncEnabled(true);
      clearCourseEvalAssociations();
      clearAiProviderConfig();
    }
  });

  it("enriches titles and descriptions with AI when user rescans after configuring AI a posteriori", async () => {
    const user = userEvent.setup();
    clearAiProviderConfig();
    clearCourseEvalAssociations();

    const rankSpy = vi.spyOn(candidatesLib, "rankEvaluationCandidates").mockResolvedValue([
      {
        id: "file-enrich",
        courseId: 303,
        title: "Plan_Bolsillo_303.pdf",
        source: "pdf",
        filename: "Plan_Bolsillo_303.pdf",
        textContent: `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    02         9.00    1.80   15/01/2027   Resolución de problemas.
SEMANA/COMPETENCIAS
Semana 2
T5 ÉTICA HACKER Y CTI.`,
        downloaded: true,
        priorityScore: 95,
        detectedDates: ["15/01/2027"],
        hasDateSignals: true,
      },
    ]);

    mswServer.use(
      http.post("https://api.openai.com/v1/chat/completions", () =>
        HttpResponse.json({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    index: 0,
                    title: "Práctica 1: Ética Hacker y CTI",
                    description: "Semana 2: Resolución de problemas de ética hacker y CTI.",
                  },
                ]),
              },
            },
          ],
        }),
      ),
    );

    try {
      const onEvaluationsSaved = vi.fn<() => void>();
      renderWithQueryClient(
        <CalendarAiExtractorControl
          courses={[
            {
              id: 303,
              name: "Ciberseguridad",
              course_code: "CS-303",
              is_favorite: true,
            },
          ]}
          courseColorById={{ 303: "#2A7F62" }}
          onEvaluationsSaved={onEvaluationsSaved}
        />,
      );

      // Initial background extraction runs without AI
      let initialEventId: string | undefined;
      await waitFor(async () => {
        const stored = await getStoredCustomEvents();
        const ev = stored.find(
          (item) => item.courseId === 303 && item.fileOrigin === "file-enrich",
        );
        expect(ev?.title).toBe("Resolución de problemas");
        expect(ev?.description).toBe("Semana 2");
        initialEventId = ev?.id;
      });
      expect(initialEventId).toBeTruthy();

      // User configures AI a posteriori and clicks "Reescanear"
      saveAiProviderConfig(sampleProviderConfig);
      await user.click(screen.getByRole("button", { name: /eventos extraídos/i }));
      await waitFor(() => {
        expect(screen.queryByTestId("course-selector-loading-303")).toBeNull();
      });

      await user.click(screen.getByRole("button", { name: /reescanear ciberseguridad/i }));

      await waitFor(async () => {
        const stored = await getStoredCustomEvents();
        const matching = stored.filter(
          (item) => item.courseId === 303 && item.fileOrigin === "file-enrich",
        );
        expect(matching).toHaveLength(1);
        const ev = matching[0];
        expect(ev?.id).toBe(initialEventId);
        expect(ev?.title).toBe("Práctica 1: Ética Hacker y CTI");
        expect(ev?.description).toBe("Semana 2: Resolución de problemas de ética hacker y CTI.");
        expect(ev?.weightPercent).toBe(9);
      });
    } finally {
      rankSpy.mockRestore();
      clearCourseEvalAssociations();
      clearAiProviderConfig();
    }
  });

  it("shows 'Sin evaluaciones posteriores a hoy' when only past dates exist without associated events, and keeps selection when associated events exist", async () => {
    const user = userEvent.setup();
    clearAiProviderConfig();
    clearCourseEvalAssociations();

    const pastDocContent = `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    02        15.00    3.00   10/01/2025   Parcial pasado.`;

    const rankSpy = vi
      .spyOn(candidatesLib, "rankEvaluationCandidates")
      .mockImplementation(async (input) => [
        {
          id: `file-past-${input.courseId}`,
          courseId: input.courseId,
          title: `Plan_Pasado_${input.courseId}.pdf`,
          source: "pdf",
          filename: `Plan_Pasado_${input.courseId}.pdf`,
          textContent: pastDocContent,
          downloaded: true,
          priorityScore: 95,
          detectedDates: ["10/01/2025"],
          hasDateSignals: true,
        },
      ]);

    // Pre-seed an existing associated event ONLY for course 502 (not for 501)
    await saveCustomEvents([
      {
        id: "502-file-past-502-1-parcial-pasado",
        courseId: 502,
        courseName: "Materia Con Eventos",
        title: "Parcial pasado",
        date: "2025-01-10T00:00:00-04:00",
        weightPercent: 15,
        fileOrigin: "file-past-502",
        updatedAt: "2025-01-01T00:00:00.000Z",
        deletedAt: null,
      },
    ]);

    try {
      renderWithQueryClient(
        <CalendarAiExtractorControl
          courses={[
            { id: 501, name: "Materia Sin Eventos", course_code: "M501", is_favorite: true },
            { id: 502, name: "Materia Con Eventos", course_code: "M502", is_favorite: true },
          ]}
          courseColorById={{ 501: "#2A7F62", 502: "#1B77AD" }}
          onEvaluationsSaved={vi.fn<() => void>()}
        />,
      );

      // Wait for auto-scan to process both courses
      await waitFor(() => {
        expect(rankSpy).toHaveBeenCalledTimes(2);
      });

      await user.click(screen.getByRole("button", { name: /eventos extraídos/i }));
      await waitFor(() => {
        expect(screen.queryByTestId("course-selector-loading-501")).toBeNull();
        expect(screen.queryByTestId("course-selector-loading-502")).toBeNull();
      });

      // Course 501 has NO associated events -> shows "Sin evaluaciones posteriores a hoy" and empty select value
      const select501 = screen.getByLabelText(
        /Documento de evaluaciones para Materia Sin Eventos/i,
      ) as HTMLSelectElement;
      expect(select501.value).toBe("");
      expect(screen.getAllByText("Sin evaluaciones posteriores a hoy").length).toBeGreaterThan(0);

      // Course 502 HAS existing associated events -> keeps the document selected and preserves its events
      const select502 = screen.getByLabelText(
        /Documento de evaluaciones para Materia Con Eventos/i,
      ) as HTMLSelectElement;
      expect(select502.value).toBe("file-past-502");
      expect(screen.getByText(/Plan_Pasado_502\.pdf \(1 evaluación\)/i)).toBeInTheDocument();
    } finally {
      rankSpy.mockRestore();
      clearCourseEvalAssociations();
      clearAiProviderConfig();
    }
  });

  it("rescans all courses when clicking 'Volver a reescanear todo' and enriches them with AI", async () => {
    const user = userEvent.setup();
    clearAiProviderConfig();
    clearCourseEvalAssociations();
    setStoredOfflineSyncEnabled(false);

    const rankSpy = vi
      .spyOn(candidatesLib, "rankEvaluationCandidates")
      .mockImplementation(async (input) => [
        {
          id: `file-all-${input.courseId}`,
          courseId: input.courseId,
          title: `Plan_${input.courseId}.pdf`,
          source: "pdf",
          filename: `Plan_${input.courseId}.pdf`,
          textContent: `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    03        15.00    3.00   20/01/2027   Prueba escrita.`,
          downloaded: true,
          priorityScore: 95,
          detectedDates: ["20/01/2027"],
          hasDateSignals: true,
        },
      ]);

    mswServer.use(
      http.post("https://api.openai.com/v1/chat/completions", () =>
        HttpResponse.json({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    index: 0,
                    title: "Parcial Enriquecido",
                    description: "Semana 3: Temas enriquecidos con IA.",
                  },
                ]),
              },
            },
          ],
        }),
      ),
    );

    try {
      saveAiProviderConfig(sampleProviderConfig);
      const onEvaluationsSaved = vi.fn<() => void>();
      renderWithQueryClient(
        <CalendarAiExtractorControl
          courses={[
            { id: 601, name: "Curso A", course_code: "CA", is_favorite: true },
            { id: 602, name: "Curso B", course_code: "CB", is_favorite: true },
          ]}
          courseColorById={{ 601: "#2A7F62", 602: "#1B77AD" }}
          onEvaluationsSaved={onEvaluationsSaved}
        />,
      );

      await user.click(screen.getByRole("button", { name: /eventos extraídos/i }));
      await waitFor(() => {
        expect(screen.queryByTestId("course-selector-loading-601")).toBeNull();
        expect(screen.queryByTestId("course-selector-loading-602")).toBeNull();
      });

      await user.click(screen.getByRole("button", { name: /reescanear todo/i }));

      await waitFor(async () => {
        const stored = await getStoredCustomEvents();
        const evA = stored.find((item) => item.courseId === 601);
        const evB = stored.find((item) => item.courseId === 602);
        expect(evA?.title).toBe("Parcial Enriquecido");
        expect(evA?.description).toBe("Semana 3: Temas enriquecidos con IA.");
        expect(evB?.title).toBe("Parcial Enriquecido");
        expect(evB?.description).toBe("Semana 3: Temas enriquecidos con IA.");
      });
      expect(onEvaluationsSaved).toHaveBeenCalled();
    } finally {
      rankSpy.mockRestore();
      setStoredOfflineSyncEnabled(true);
      clearCourseEvalAssociations();
      clearAiProviderConfig();
    }
  });

  it("enriches titles and descriptions with AI during automatic background extraction when AI is configured", async () => {
    clearAiProviderConfig();
    clearCourseEvalAssociations();
    saveAiProviderConfig(sampleProviderConfig);

    const rankSpy = vi.spyOn(candidatesLib, "rankEvaluationCandidates").mockResolvedValue([
      {
        id: "file-auto-ai",
        courseId: 707,
        title: "Plan_Auto_707.pdf",
        source: "pdf",
        filename: "Plan_Auto_707.pdf",
        textContent: `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    02        10.00    2.00   22/01/2027   Resolución de problemas.
SEMANA/COMPETENCIAS
Semana 2
T5 ÉTICA HACKER Y CTI.`,
        downloaded: true,
        priorityScore: 95,
        detectedDates: ["22/01/2027"],
        hasDateSignals: true,
      },
    ]);

    mswServer.use(
      http.post("https://api.openai.com/v1/chat/completions", () =>
        HttpResponse.json({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    index: 0,
                    title: "Práctica 1: Ética Hacker y CTI",
                    description: "Semana 2: Resolución de problemas de ética hacker y CTI.",
                  },
                ]),
              },
            },
          ],
        }),
      ),
    );

    try {
      renderWithQueryClient(
        <CalendarAiExtractorControl
          courses={[
            {
              id: 707,
              name: "Ciberseguridad Aplicada",
              course_code: "CS-707",
              is_favorite: true,
            },
          ]}
          courseColorById={{ 707: "#2A7F62" }}
          onEvaluationsSaved={vi.fn<() => void>()}
        />,
      );

      await waitFor(async () => {
        const stored = await getStoredCustomEvents();
        const ev = stored.find(
          (item) => item.courseId === 707 && item.fileOrigin === "file-auto-ai",
        );
        expect(ev?.title).toBe("Práctica 1: Ética Hacker y CTI");
        expect(ev?.description).toBe("Semana 2: Resolución de problemas de ética hacker y CTI.");
        expect(ev?.weightPercent).toBe(10);
      });
    } finally {
      rankSpy.mockRestore();
      clearCourseEvalAssociations();
      clearAiProviderConfig();
    }
  });

  it("waits for remote calendar sync before automatic background extraction so existing remote event IDs are reused without duplicates", async () => {
    clearAiProviderConfig();
    clearCourseEvalAssociations();
    saveAiProviderConfig(sampleProviderConfig);
    setStoredPat("pat-auto-sync-dedupe");
    setStoredServerSyncEnabled(true);

    const remoteLegacyEvent: CustomCalendarEvent = {
      id: "808-file-remote-legacy-1-tall2",
      courseId: 808,
      courseName: "Investigación de Operaciones",
      title: "Tall2",
      date: "2027-01-22T00:00:00-04:00",
      weightPercent: 10,
      description: "Semana 2",
      fileOrigin: "file-remote-legacy",
      updatedAt: "2026-12-26T10:00:00.000Z",
      deletedAt: null,
    };

    const syncedBodies: unknown[] = [];
    mswServer.use(
      http.get("*/calendar/events", async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
        return HttpResponse.json({
          ok: true,
          synced: true,
          deletedEventUids: [],
          customEvents: [remoteLegacyEvent],
          lastSeenActivityAt: null,
        });
      }),
      http.put("*/calendar/events", async ({ request }) => {
        const body = (await request.json()) as { customEvents?: CustomCalendarEvent[] };
        syncedBodies.push(body);
        return HttpResponse.json({
          ok: true,
          synced: true,
          deletedEventUids: [],
          customEvents: body.customEvents ?? [remoteLegacyEvent],
        });
      }),
      http.post("https://api.openai.com/v1/chat/completions", () =>
        HttpResponse.json({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    index: 0,
                    title: "Taller 2: Pronóstico y Regresión",
                    description: "Semana 2: Taller de pronóstico y regresión lineal.",
                  },
                ]),
              },
            },
          ],
        }),
      ),
    );

    const rankSpy = vi.spyOn(candidatesLib, "rankEvaluationCandidates").mockResolvedValue([
      {
        id: "file-remote-legacy",
        courseId: 808,
        title: "Plan_808.pdf",
        source: "pdf",
        filename: "Plan_808.pdf",
        textContent: `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    02        10.00    2.00   22/01/2027   Tall2.
SEMANA/COMPETENCIAS
Semana 2
T1 PRONÓSTICO Y REGRESIÓN.`,
        downloaded: true,
        priorityScore: 95,
        detectedDates: ["22/01/2027"],
        hasDateSignals: true,
      },
    ]);

    try {
      renderWithQueryClient(
        <CalendarAiExtractorControl
          courses={[
            {
              id: 808,
              name: "Investigación de Operaciones",
              course_code: "IO-808",
              is_favorite: true,
            },
          ]}
          courseColorById={{ 808: "#2A7F62" }}
          onEvaluationsSaved={vi.fn<() => void>()}
        />,
      );

      await waitFor(async () => {
        const stored = await getStoredCustomEvents();
        const matching = stored.filter(
          (item) => item.courseId === 808 && item.fileOrigin === "file-remote-legacy",
        );
        expect(matching).toHaveLength(1);
        expect(matching[0]?.id).toBe("808-file-remote-legacy-1-tall2");
        expect(matching[0]?.title).toBe("Taller 2: Pronóstico y Regresión");
      });

      // Because serverSyncEnabled is true (even with calendarFeedEnabled false), the updated event syncs immediately
      await waitFor(() => {
        expect(syncedBodies.length).toBeGreaterThanOrEqual(1);
      });
    } finally {
      rankSpy.mockRestore();
      setStoredPat(null);
      setStoredServerSyncEnabled(false);
      clearCourseEvalAssociations();
      clearAiProviderConfig();
    }
  });
});
