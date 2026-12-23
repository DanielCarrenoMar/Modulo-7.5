import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import { saveCustomEvents } from "../../lib/sync/db.ts";
import { localScheduleRepository } from "../schedule/scheduleRepository.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

function isoAtUtcMinus4Offset(baseNowMs: number, offsetDays: number): string {
  const dayMs = 24 * 60 * 60 * 1000;
  const target = Reflect.construct(Date, [baseNowMs + offsetDays * dayMs]) as Date;
  const shifted = Reflect.construct(Date, [target.getTime() - 4 * 60 * 60 * 1000]) as Date;
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}T18:00:00-04:00`;
}

function dateInputAtUtcMinus4Offset(baseNowMs: number, offsetDays: number): string {
  return isoAtUtcMinus4Offset(baseNowMs, offsetDays).slice(0, 10);
}

describe("calendar editing, days remaining, and week separators", () => {
  it("shows days remaining and separates events into week groups", async () => {
    const user = userEvent.setup();
    const now = Date.now();
    // Pick offsets relative to today's UTC-4 date so we always cover:
    // - today (Esta semana)
    // - next week (+7 days -> Próxima semana)
    // - two weeks ahead (+14 days -> Semana del <lunes>)
    const todayIso = isoAtUtcMinus4Offset(now, 0);
    const nextWeekIso = isoAtUtcMinus4Offset(now, 7);
    const twoWeeksIso = isoAtUtcMinus4Offset(now, 14);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () =>
        HttpResponse.json([
          {
            id: 9901,
            course_id: 101,
            name: "Quiz de Hoy",
            description:
              '<p>Traer calculadora&nbsp;<a class="instructure_file_link" href="https://modulo7.ucab.edu.ve/courses/101/files/701">Guia.pdf</a></p>',
            due_at: todayIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9901",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
          {
            id: 9902,
            course_id: 101,
            name: "Proyecto Próxima Semana",
            description: null,
            due_at: nextWeekIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9902",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
          {
            id: 9903,
            course_id: 101,
            name: "Examen en Dos Semanas",
            description: null,
            due_at: twoWeeksIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9903",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    await screen.findByText("Quiz de Hoy");
    expect(screen.queryByText(/Traer calculadora/i)).not.toBeInTheDocument();
    expect(screen.getByText("1 PDF adjunto")).toBeInTheDocument();
    expect(screen.getByText("Hoy")).toBeInTheDocument();
    expect(screen.getByText("En 7 días")).toBeInTheDocument();
    expect(screen.getByText("En 14 días")).toBeInTheDocument();
    expect(screen.getAllByText("1 tarea pendiente")).toHaveLength(3);

    expect(screen.getByRole("heading", { name: "Esta semana" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Próxima semana" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Semana del \d+ de /i })).toBeInTheDocument();
  });

  it("edits an AI evaluation event and syncs the updated fields to IndexedDB and worker", async () => {
    const user = userEvent.setup();
    const now = Date.now();
    const initialDate = dateInputAtUtcMinus4Offset(now, 2);
    const updatedDate = dateInputAtUtcMinus4Offset(now, 10);
    const syncedPayloads: unknown[] = [];

    await saveCustomEvents([
      {
        id: "eval-edit-1",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Parcial I",
        date: initialDate,
        weightPercent: 20,
        description: "Temas 1 al 3",
      },
    ]);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
      http.get("*/calendar/events", () =>
        HttpResponse.json({
          ok: true,
          synced: true,
          deletedEventUids: [],
          customEvents: [],
        }),
      ),
      http.put("*/calendar/events", async ({ request }) => {
        const body = (await request.json()) as { customEvents?: unknown[] };
        syncedPayloads.push(body);
        return HttpResponse.json({
          ok: true,
          synced: true,
          deletedEventUids: [],
          customEvents: body.customEvents ?? [],
        });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    await screen.findByText("Parcial I");
    await user.click(screen.getByText("Parcial I"));
    await screen.findByRole("heading", { name: "Parcial I" });

    await user.clear(screen.getByLabelText("Nombre"));
    await user.type(screen.getByLabelText("Nombre"), "Parcial I Reprogramado");
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: updatedDate } });
    await user.clear(screen.getByLabelText("Ponderación (%)"));
    await user.type(screen.getByLabelText("Ponderación (%)"), "25");
    await user.clear(screen.getByLabelText("Descripción"));
    await user.type(screen.getByLabelText("Descripción"), "Temas 1 al 4, aula 203");

    await user.click(screen.getByRole("button", { name: "Guardar" }));

    await screen.findByRole("heading", { name: "Calendario de entregas" });
    expect(await screen.findByText("Parcial I Reprogramado")).toBeInTheDocument();
    expect(screen.getByText("25%")).toBeInTheDocument();
    expect(screen.getByText("En 10 días")).toBeInTheDocument();

    await waitFor(() => {
      expect(
        syncedPayloads.some(
          (payload) =>
            JSON.stringify(payload).includes("Parcial I Reprogramado") &&
            JSON.stringify(payload).includes("Temas 1 al 4, aula 203"),
        ),
      ).toBe(true);
    });

    cleanup();
    render(<App />);
    await user.click(await screen.findByRole("link", { name: /calendario/i }));
    expect(await screen.findByText("Parcial I Reprogramado")).toBeInTheDocument();
  });

  it("applies schedule times to existing date-only custom events and updates them when editing the date", async () => {
    const user = userEvent.setup();
    const syncedPayloads: unknown[] = [];

    await localScheduleRepository.save(
      [
        {
          id: "101-1-480-590",
          nrc: "101",
          courseName: "Ingeniería de Software II",
          professor: "Lárez Mata, Jesús",
          dayOfWeek: 1, // Monday
          startTime: "08:00",
          endTime: "09:50",
          startMinutes: 480,
          endMinutes: 590,
          room: "LBDAT",
        },
        {
          id: "101-3-600-710",
          nrc: "101",
          courseName: "Ingeniería de Software II",
          professor: "Lárez Mata, Jesús",
          dayOfWeek: 3, // Wednesday
          startTime: "10:00",
          endTime: "11:50",
          startMinutes: 600,
          endMinutes: 710,
          room: "LBDAT",
        },
      ],
      {
        fileName: "Horario 202715.pdf",
        importedAt: "2026-12-22T12:00:00.000Z",
        totalBlocks: 2,
        uniqueNrcs: 1,
        pageCount: 1,
      },
    );

    // 2026-12-21 is Monday (class at 08:00); 2026-12-23 is Wednesday (class at 10:00); 2026-12-22 is Tuesday (no class)
    await saveCustomEvents([
      {
        id: "eval-sched-existing",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Taller Existente",
        date: "2026-12-21",
        weightPercent: 15,
      },
      {
        id: "eval-sched-manual",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Reunión Manual",
        date: "2026-12-21T14:30:00-04:00",
        weightPercent: null,
      },
    ]);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
      http.get("*/calendar/events", () =>
        HttpResponse.json({
          ok: true,
          synced: true,
          deletedEventUids: [],
          customEvents: [],
        }),
      ),
      http.put("*/calendar/events", async ({ request }) => {
        const body = (await request.json()) as { customEvents?: unknown[] };
        syncedPayloads.push(body);
        return HttpResponse.json({
          ok: true,
          synced: true,
          deletedEventUids: [],
          customEvents: body.customEvents ?? [],
        });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    // Existing date-only event automatically gets the Monday 08:00 start time
    await screen.findByText("Taller Existente");
    expect(screen.getByText(/8:00/i)).toBeInTheDocument();

    // Opening it in edit mode pre-fills course and 08:00, and updates automatically when changing the date
    await user.click(screen.getByText("Taller Existente"));
    await screen.findByRole("heading", { name: "Taller Existente" });
    expect(screen.getByLabelText(/materia asociada/i)).toHaveValue("101");
    const timeInput = screen.getByLabelText("Hora (opcional)");
    expect(timeInput).toHaveValue("08:00");

    // Moving to Tuesday (no class) clears the auto-filled time
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-12-22" } });
    expect(timeInput).toHaveValue("");

    // Moving to Wednesday (10:00 class) updates the time to 10:00
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-12-23" } });
    expect(timeInput).toHaveValue("10:00");

    await user.click(screen.getByRole("button", { name: "Guardar" }));
    await screen.findByRole("heading", { name: "Calendario de entregas" });
    await waitFor(() => {
      expect(
        syncedPayloads.some((payload) =>
          JSON.stringify(payload).includes("2026-12-23T10:00:00-04:00"),
        ),
      ).toBe(true);
    });

    // Editing an event with a manually set time preserves that manual time when changing date
    await user.click(await screen.findByText("Reunión Manual"));
    await screen.findByRole("heading", { name: "Reunión Manual" });
    const manualTimeInput = screen.getByLabelText("Hora (opcional)");
    expect(manualTimeInput).toHaveValue("14:30");
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-12-23" } });
    expect(manualTimeInput).toHaveValue("14:30");
  });
});
