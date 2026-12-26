import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("S4: Custom calendar events and manual event creation in CalendarEventDetailPage", () => {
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

    // Required fields: title and date; optional: time, description, weightPercent (0-100), course
    const titleInput = screen.getByLabelText("Nombre");
    const descriptionInput = screen.getByLabelText("Descripción");
    const dateInput = screen.getByLabelText("Fecha");
    const timeInput = screen.getByLabelText("Hora (opcional)");
    const weightInput = screen.getByLabelText("Ponderación (%)");
    const courseSelect = screen.getByLabelText("Materia asociada (opcional)");
    expect(timeInput).toHaveAttribute("type", "time");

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
    expect(screen.getByText(/Mar 15 dic/i)).toBeInTheDocument();
    expect(screen.queryByText(/vence:/i)).not.toBeInTheDocument();

    // Verify persistence across app remount
    cleanup();
    render(<App />);
    await user.click(await screen.findByRole("link", { name: /calendario/i }));
    expect(await screen.findByText("Taller Presencial")).toBeInTheDocument();
    expect(screen.getByText(/20%/)).toBeInTheDocument();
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

  it("allows setting an optional time when creating an event and shows it on the card", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /calendario/i }));
    await user.click(await screen.findByRole("button", { name: /crear evento/i }));
    await screen.findByRole("heading", { name: "Nuevo evento" });

    await user.type(screen.getByLabelText("Nombre"), "Defensa de Proyecto");
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-12-16" } });
    fireEvent.change(screen.getByLabelText("Hora (opcional)"), { target: { value: "14:30" } });
    await user.click(screen.getByRole("button", { name: "Crear" }));

    await screen.findByRole("heading", { name: "Calendario de entregas" });
    expect(await screen.findByText("Defensa de Proyecto")).toBeInTheDocument();
    expect(screen.getByText(/Mié 16 dic\s*•\s*2:30 PM/i)).toBeInTheDocument();
    expect(screen.queryByText(/vence:/i)).not.toBeInTheDocument();
  });

  it("renders the create-event icon button to the left of 'Eventos extraídos' on desktop and hides the mobile FAB", async () => {
    const user = userEvent.setup();
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn<(query: string) => MediaQueryList>((query: string) => ({
        matches: query.includes("min-width: 1024px"),
        media: query,
        onchange: null,
        addListener: vi.fn<() => void>(),
        removeListener: vi.fn<() => void>(),
        addEventListener: vi.fn<() => void>(),
        removeEventListener: vi.fn<() => void>(),
        dispatchEvent: vi.fn<() => boolean>(() => false),
      })),
    });

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /calendario/i }));
      await screen.findByRole("heading", { name: "Calendario de entregas" });

      const desktopCreateBtn = screen.getByTestId("calendar-create-event-desktop");
      const extractBtn = screen.getByRole("button", { name: /eventos extraídos/i });
      expect(screen.queryByTestId("calendar-create-event-fab")).not.toBeInTheDocument();
      // Icon-only button with no visible text content, placed before "Eventos extraídos" in DOM order
      expect(desktopCreateBtn.textContent?.trim()).toBe("");
      expect(
        desktopCreateBtn.compareDocumentPosition(extractBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      await user.click(desktopCreateBtn);
      await screen.findByRole("heading", { name: "Nuevo evento" });
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });
});
