import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import * as dbModule from "../../lib/storage/db.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

const dbExports = dbModule as Record<string, unknown>;

describe("S4: Custom calendar events (zero legacy) and manual event creation in CalendarEventDetailPage", () => {
  it("uses custom event storage helpers in IndexedDB without legacy aiEvaluation helpers", () => {
    expect(typeof dbExports.getStoredCustomEvents).toBe("function");
    expect(typeof dbExports.saveCustomEvents).toBe("function");
    expect(typeof dbExports.deleteCustomEvent).toBe("function");

    // Zero legacy helpers allowed
    expect("getStoredAiEvaluations" in dbExports).toBe(false);
    expect("saveAiEvaluations" in dbExports).toBe(false);
    expect("deleteAiEvaluation" in dbExports).toBe(false);
  });

  it("reuses the event detail screen for manual event creation, validates fields, and saves custom event", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /calendario/i }));

    const createButton = await screen.findByRole("button", {
      name: /crear evento|nuevo evento|agregar evento/i,
    });
    await user.click(createButton);

    await screen.findByRole("heading", { name: "Nuevo evento" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cancelar/i })).not.toBeInTheDocument();

    // Required fields: title and date; optional: description, weightPercent (0-100), course
    const titleInput = screen.getByLabelText("Nombre");
    const descriptionInput = screen.getByLabelText("Descripción");
    const dateInput = screen.getByLabelText("Fecha");
    const weightInput = screen.getByLabelText("Ponderación (%)");
    const courseSelect = screen.getByLabelText(/materia/i);

    // Invalid weight (> 100) should block submission
    await user.type(titleInput, "Taller Presencial");
    fireEvent.change(dateInput, { target: { value: "2026-12-15" } });
    await user.type(weightInput, "150");
    await user.click(screen.getByRole("button", { name: "Crear" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/0 y 100/i);
    expect(screen.getByRole("heading", { name: "Nuevo evento" })).toBeInTheDocument();

    // Valid submission
    await user.clear(weightInput);
    await user.type(weightInput, "20");
    await user.type(descriptionInput, "Llevar laptop y guía impresa");
    await user.selectOptions(courseSelect, "101");

    await user.click(screen.getByRole("button", { name: "Crear" }));

    await screen.findByRole("heading", { name: "Calendario de entregas" });
    expect(await screen.findByText("Taller Presencial")).toBeInTheDocument();
    expect(screen.getByText(/20%/)).toBeInTheDocument();

    // Verify stored as custom event in IndexedDB
    const getStoredCustomEvents = dbExports.getStoredCustomEvents as () => Promise<
      Array<{
        title: string;
        weightPercent: number | null;
        description?: string;
        courseId?: number;
      }>
    >;
    const saved = await getStoredCustomEvents();
    expect(
      saved.some(
        (event) =>
          event.title === "Taller Presencial" &&
          event.weightPercent === 20 &&
          event.description === "Llevar laptop y guía impresa" &&
          event.courseId === 101,
      ),
    ).toBe(true);
  });

  it("returns to calendar immediately after local save without waiting for server sync confirmation", async () => {
    const user = userEvent.setup();
    let resolveServerSync: ((value: Response) => void) | undefined;
    const syncedPayloads: unknown[] = [];

    mswServer.use(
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
        return await new Promise<Response>((resolve) => {
          resolveServerSync = resolve;
        });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));
    await user.click(await screen.findByRole("button", { name: /crear evento/i }));
    await screen.findByRole("heading", { name: "Nuevo evento" });

    await user.type(screen.getByLabelText("Nombre"), "Evento Sin Espera");
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-12-20" } });
    await user.click(screen.getByRole("button", { name: "Crear" }));

    // Navigates back to calendar immediately while PUT /calendar/events is still pending
    await screen.findByRole("heading", { name: "Calendario de entregas" });
    expect(await screen.findByText("Evento Sin Espera")).toBeInTheDocument();

    // Background sync request was dispatched and can resolve afterwards
    await waitFor(() => {
      expect(resolveServerSync).toBeDefined();
      expect(
        syncedPayloads.some((payload) => JSON.stringify(payload).includes("Evento Sin Espera")),
      ).toBe(true);
    });

    resolveServerSync?.(
      HttpResponse.json({
        ok: true,
        synced: true,
        deletedEventUids: [],
        customEvents: [],
      }),
    );
  });
});
