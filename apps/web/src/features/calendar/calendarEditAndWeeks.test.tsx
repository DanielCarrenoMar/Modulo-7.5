import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import {
  getCalendarEventOverrides,
  getStoredCustomEvents,
  saveCustomEvents,
} from "../../lib/storage/db.ts";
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
            description: "<p>Traer calculadora</p>",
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
    expect(screen.getByText("Traer calculadora")).toBeInTheDocument();
    expect(screen.getByText("Hoy")).toBeInTheDocument();
    expect(screen.getByText("Faltan 7 días")).toBeInTheDocument();
    expect(screen.getByText("Faltan 14 días")).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Esta semana" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Próxima semana" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Semana del \d+ de /i })).toBeInTheDocument();
  });

  it("edits a Canvas event's title, weight, description, and date and persists the override", async () => {
    const user = userEvent.setup();
    const now = Date.now();
    const initialIso = isoAtUtcMinus4Offset(now, 1);
    const updatedDate = dateInputAtUtcMinus4Offset(now, 8);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () =>
        HttpResponse.json([
          {
            id: 9910,
            course_id: 101,
            name: "Entrega Original",
            description: "<p>Descripción vieja</p>",
            due_at: initialIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9910",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    await screen.findByText("Entrega Original");
    expect(screen.getByText("Falta 1 día")).toBeInTheDocument();

    await user.click(screen.getByText("Entrega Original"));
    await screen.findByRole("heading", { name: "Entrega Original" });

    const nameInput = screen.getByLabelText("Nombre");
    const dateInput = screen.getByLabelText("Fecha");
    const weightInput = screen.getByLabelText("Ponderación (%)");
    const descriptionInput = screen.getByLabelText("Descripción");
    expect(descriptionInput).toHaveAttribute("rows", "6");

    await user.clear(nameInput);
    await user.type(nameInput, "Entrega Editada");
    fireEvent.change(dateInput, { target: { value: updatedDate } });
    await user.clear(weightInput);
    await user.type(weightInput, "30");
    await user.clear(descriptionInput);
    await user.type(descriptionInput, "Subir informe final y presentación");

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await screen.findByRole("heading", { name: "Calendario de entregas" });
    expect(await screen.findByText("Entrega Editada")).toBeInTheDocument();
    expect(screen.getByText("30%")).toBeInTheDocument();
    expect(screen.getByText("Subir informe final y presentación")).toBeInTheDocument();
    expect(screen.getByText("Faltan 8 días")).toBeInTheDocument();

    await waitFor(async () => {
      const overrides = await getCalendarEventOverrides();
      expect(overrides["assignment-9910@modulo7.ucab.edu.ve"]).toEqual({
        uid: "assignment-9910@modulo7.ucab.edu.ve",
        title: "Entrega Editada",
        weightPercent: 30,
        description: "Subir informe final y presentación",
        dueAt: `${updatedDate}T00:00:00-04:00`,
      });
    });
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

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await screen.findByRole("heading", { name: "Calendario de entregas" });
    expect(await screen.findByText("Parcial I Reprogramado")).toBeInTheDocument();
    expect(screen.getByText("25%")).toBeInTheDocument();
    expect(screen.getByText("Temas 1 al 4, aula 203")).toBeInTheDocument();
    expect(screen.getByText("Faltan 10 días")).toBeInTheDocument();

    await waitFor(async () => {
      const stored = await getStoredCustomEvents();
      expect(stored).toEqual([
        {
          id: "eval-edit-1",
          courseId: 101,
          courseName: "Ingeniería de Software II",
          title: "Parcial I Reprogramado",
          date: updatedDate,
          weightPercent: 25,
          description: "Temas 1 al 4, aula 203",
        },
      ]);
    });

    await waitFor(() => {
      expect(
        syncedPayloads.some((payload) =>
          JSON.stringify(payload).includes("Parcial I Reprogramado"),
        ),
      ).toBe(true);
    });
  });
});
