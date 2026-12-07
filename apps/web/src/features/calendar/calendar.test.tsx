import { QueryClientProvider } from "@tanstack/react-query";
import { fixtureAssignmentsByCourse } from "@modulo7/shared/fixtures";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { createQueryClient } from "../../app/queryClient.ts";
import { saveCustomEvents } from "../../lib/storage/db.ts";
import { setStoredPat } from "../../lib/storage/preferences.ts";
import { authenticateWithPat, setupIcsDownloadCapture } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";
import { CalendarPage } from "./CalendarPage.tsx";
import { CalendarUndoProvider } from "./CalendarUndoContext.tsx";

async function openEventDetail(user: ReturnType<typeof userEvent.setup>, titleText: string) {
  await user.click(screen.getByText(titleText));
  return await screen.findByRole("heading", { name: titleText });
}

function mockUserAgent(userAgent: string): () => void {
  const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, "userAgent");
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: userAgent,
  });

  return () => {
    if (originalDescriptor) {
      Object.defineProperty(navigator, "userAgent", originalDescriptor);
    } else {
      Reflect.deleteProperty(navigator, "userAgent");
    }
  };
}

describe("deadlines calendar and default calendar integration", () => {
  it("lists only published favorite-course assignment due dates in chronological order", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () =>
        HttpResponse.json([
          ...(fixtureAssignmentsByCourse[101] ?? []),
          {
            id: 9801,
            course_id: 101,
            name: "Tarea sin fecha límite",
            description: null,
            due_at: null,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9801",
            updated_at: "2026-11-20T00:00:00Z",
            published: true,
          },
          {
            id: 9802,
            course_id: 101,
            name: "Borrador no publicado",
            description: null,
            due_at: "2026-12-03T12:00:00Z",
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9802",
            updated_at: "2026-11-20T00:00:00Z",
            published: false,
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/99/assignments", () =>
        HttpResponse.json([
          {
            id: 9803,
            course_id: 99,
            name: "Tarea de materia no favorita",
            description: null,
            due_at: "2026-12-04T12:00:00Z",
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/99/assignments/9803",
            updated_at: "2026-11-20T00:00:00Z",
            published: true,
          },
        ]),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    const first = await screen.findByText("Entrega 1: Documento de Requisitos");
    const second = screen.getByText("Laboratorio Raft");
    const third = screen.getByText("Parcial 1 (Supervisado)");

    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(second.compareDocumentPosition(third) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    expect(screen.queryByText("Tarea sin fecha límite")).not.toBeInTheDocument();
    expect(screen.queryByText("Borrador no publicado")).not.toBeInTheDocument();
    expect(screen.queryByText("Tarea de materia no favorita")).not.toBeInTheDocument();
  });

  it("hides action buttons on calendar cards and opens detail page with neutral add-to-calendar action", async () => {
    const user = userEvent.setup();
    const capture = setupIcsDownloadCapture();

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /calendario/i }));
      await screen.findByText("Entrega 1: Documento de Requisitos");

      expect(screen.queryByRole("button", { name: /exportar/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /google/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /guardar.*\.ics/i })).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /agregar al calendario/i }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^editar/i })).not.toBeInTheDocument();

      await openEventDetail(user, "Entrega 1: Documento de Requisitos");
      expect(screen.getByRole("button", { name: "Volver" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Cancelar" })).not.toBeInTheDocument();

      const deleteButton = screen.getByRole("button", {
        name: "Eliminar Entrega 1: Documento de Requisitos",
      });
      const singleButton = screen.getByRole("button", { name: /agregar al calendario/i });
      const saveButton = screen.getByRole("button", { name: "Guardar" });
      expect(singleButton.className).not.toContain("bg-[var(--brand-primary)]");
      expect(singleButton.className).toContain("flex-1");
      expect(
        deleteButton.compareDocumentPosition(singleButton) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(
        singleButton.compareDocumentPosition(saveButton) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

      await user.click(singleButton);
      const singleExport = await capture.getDownloadedIcs();
      expect(singleExport.content).toContain("BEGIN:VCALENDAR");
      expect(singleExport.content).toContain("VERSION:2.0");
      expect(singleExport.content).toContain("END:VCALENDAR");
      expect(singleExport.content.match(/BEGIN:VEVENT/g)).toHaveLength(1);
      expect(singleExport.content).toContain("Entrega 1: Documento de Requisitos");
      expect(singleExport.content).toMatch(/DTSTART;VALUE=DATE:\d{8}/);
      expect(singleExport.content).toMatch(/DTEND;VALUE=DATE:\d{8}/);
      expect(singleExport.content).not.toContain("Abrir en Módulo 7");
      expect(singleExport.content).not.toContain("Laboratorio Raft");

      await user.click(screen.getByRole("button", { name: "Volver" }));
      await screen.findByRole("heading", { name: "Calendario de entregas" });
    } finally {
      capture.restore();
    }
  });

  it("opens an all-day Google Calendar link on Android instead of downloading an .ics file", async () => {
    const user = userEvent.setup();
    const restoreUserAgent = mockUserAgent(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
    );

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /calendario/i }));
      await screen.findByText("Entrega 1: Documento de Requisitos");

      await openEventDetail(user, "Entrega 1: Documento de Requisitos");
      const action = screen.getByRole("link", { name: /agregar al calendario/i });
      expect(action.tagName).toBe("A");
      expect(action).toHaveAttribute("target", "_blank");
      expect(action).toHaveAttribute("rel", "noopener noreferrer");

      const href = action.getAttribute("href") ?? "";
      const parsed = URL.parse(href);
      expect(parsed?.origin).toBe("https://calendar.google.com");
      expect(parsed?.pathname).toBe("/calendar/render");
      expect(parsed?.searchParams.get("action")).toBe("TEMPLATE");
      expect(parsed?.searchParams.get("text")).toContain("Entrega 1: Documento de Requisitos");
      expect(parsed?.searchParams.get("dates")).toMatch(/^\d{8}\/\d{8}$/);
    } finally {
      restoreUserAgent();
    }
  });

  it("opens the default iOS calendar via a text/calendar data URI without download on iOS devices", async () => {
    const user = userEvent.setup();
    const restoreUserAgent = mockUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    );

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /calendario/i }));
      await screen.findByText("Entrega 1: Documento de Requisitos");

      await openEventDetail(user, "Entrega 1: Documento de Requisitos");
      const action = screen.getByRole("link", { name: /agregar al calendario/i });
      expect(action.tagName).toBe("A");
      expect(action.hasAttribute("download")).toBe(false);
      const href = action.getAttribute("href") ?? "";
      expect(href.startsWith("data:text/calendar;charset=utf-8,")).toBe(true);
      const decoded = decodeURIComponent(href.slice("data:text/calendar;charset=utf-8,".length));
      expect(decoded).toContain("BEGIN:VCALENDAR");
      expect(decoded).toContain("Entrega 1: Documento de Requisitos");
      expect(decoded).toMatch(/DTSTART;VALUE=DATE:\d{8}/);
      expect(decoded).not.toContain("Abrir en Módulo 7");
    } finally {
      restoreUserAgent();
    }
  });

  it("hides assignments that expired more than one week ago", async () => {
    const user = userEvent.setup();
    const dayMs = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const eightDaysAgoIso = (Reflect.construct(Date, [now - 8 * dayMs]) as Date).toISOString();
    const threeDaysAgoIso = (Reflect.construct(Date, [now - 3 * dayMs]) as Date).toISOString();
    const inTwoDaysIso = (Reflect.construct(Date, [now + 2 * dayMs]) as Date).toISOString();

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () =>
        HttpResponse.json([
          {
            id: 9811,
            course_id: 101,
            name: "Tarea vencida hace más de una semana",
            description: null,
            due_at: eightDaysAgoIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9811",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
          {
            id: 9812,
            course_id: 101,
            name: "Tarea vencida hace 3 días",
            description: null,
            due_at: threeDaysAgoIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9812",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
          {
            id: 9813,
            course_id: 101,
            name: "Tarea próxima",
            description: null,
            due_at: inTwoDaysIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9813",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
        ]),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    await screen.findByText("Tarea vencida hace 3 días");
    expect(screen.getByText("Tarea próxima")).toBeInTheDocument();
    expect(screen.queryByText("Tarea vencida hace más de una semana")).not.toBeInTheDocument();
  });

  it("filters calendar events by course and allows resetting to all courses", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    await screen.findByText("Entrega 1: Documento de Requisitos");
    expect(screen.getByText("Laboratorio Raft")).toBeInTheDocument();

    const filterGroup = screen.getByRole("group", { name: /filtrar por materia/i });
    const sisDistribuidosBtn = within(filterGroup).getByRole("button", {
      name: /sistemas distribuidos/i,
    });
    await user.click(sisDistribuidosBtn);

    expect(screen.getByText("Laboratorio Raft")).toBeInTheDocument();
    expect(screen.queryByText("Entrega 1: Documento de Requisitos")).not.toBeInTheDocument();

    await user.click(within(filterGroup).getByRole("button", { name: /^todas$/i }));
    expect(screen.getByText("Entrega 1: Documento de Requisitos")).toBeInTheDocument();
    expect(screen.getByText("Laboratorio Raft")).toBeInTheDocument();
  });

  it("initializes the calendar course filter from the URL query parameter", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/calendar?course=102");

    await authenticateWithPat(user);

    await screen.findByText("Laboratorio Raft");
    expect(screen.queryByText("Entrega 1: Documento de Requisitos")).not.toBeInTheDocument();

    const filterGroup = screen.getByRole("group", { name: /filtrar por materia/i });
    expect(
      within(filterGroup).getByRole("button", { name: /sistemas distribuidos/i }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("syncs course and personal filters to URL search params and falls back to all on invalid values", async () => {
    const user = userEvent.setup();
    setStoredPat("pat-ucab-valid-token");
    await saveCustomEvents([
      {
        id: "personal-1",
        courseId: 0,
        courseName: "Evento personal",
        title: "Cita médica personal",
        date: "2026-12-08",
        weightPercent: null,
      },
    ]);

    function LocationProbe() {
      const location = useLocation();
      return <output data-testid="location-search">{location.search}</output>;
    }

    function renderCalendarAt(initialEntry: string) {
      const queryClient = createQueryClient();
      return render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[initialEntry]}>
            <CalendarUndoProvider>
              <Routes>
                <Route
                  path="/calendar"
                  element={
                    <>
                      <CalendarPage />
                      <LocationProbe />
                    </>
                  }
                />
              </Routes>
            </CalendarUndoProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    }

    const firstView = renderCalendarAt("/calendar");
    await screen.findByText("Entrega 1: Documento de Requisitos");

    const filterGroup = await screen.findByRole("group", { name: /filtrar por materia/i });
    const sisDistribuidosBtn = await within(filterGroup).findByRole("button", {
      name: /sistemas distribuidos/i,
    });
    await user.click(sisDistribuidosBtn);
    expect(screen.getByTestId("location-search")).toHaveTextContent("?course=102");

    const personalBtn = await within(filterGroup).findByRole("button", {
      name: /evento personal/i,
    });
    await user.click(personalBtn);
    expect(screen.getByTestId("location-search")).toHaveTextContent("?course=personal");
    expect(screen.getByText("Cita médica personal")).toBeInTheDocument();
    expect(screen.queryByText("Entrega 1: Documento de Requisitos")).not.toBeInTheDocument();

    await user.click(within(filterGroup).getByRole("button", { name: /^todas$/i }));
    expect(screen.getByTestId("location-search").textContent).toBe("");
    expect(screen.getByText("Entrega 1: Documento de Requisitos")).toBeInTheDocument();
    firstView.unmount();

    const invalidView = renderCalendarAt("/calendar?course=invalid");
    await screen.findByText("Entrega 1: Documento de Requisitos");
    const invalidFilterGroup = await screen.findByRole("group", {
      name: /filtrar por materia/i,
    });
    expect(within(invalidFilterGroup).getByRole("button", { name: /^todas$/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await screen.findByText("Cita médica personal")).toBeInTheDocument();
    invalidView.unmount();
  });

  it("preserves URL course filters when navigating back from event detail or new event page", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    await screen.findByText("Entrega 1: Documento de Requisitos");
    const filterGroup = screen.getByRole("group", { name: /filtrar por materia/i });
    await user.click(within(filterGroup).getByRole("button", { name: /sistemas distribuidos/i }));

    expect(screen.getByText("Laboratorio Raft")).toBeInTheDocument();
    expect(screen.queryByText("Entrega 1: Documento de Requisitos")).not.toBeInTheDocument();

    await openEventDetail(user, "Laboratorio Raft");
    await user.click(screen.getByRole("button", { name: "Volver" }));

    await screen.findByText("Laboratorio Raft");
    expect(screen.queryByText("Entrega 1: Documento de Requisitos")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: /filtrar por materia/i })).getByRole("button", {
        name: /sistemas distribuidos/i,
      }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: /crear evento/i }));
    await screen.findByRole("heading", { name: "Nuevo evento" });
    await user.click(screen.getByRole("button", { name: "Volver" }));

    await screen.findByText("Laboratorio Raft");
    expect(screen.queryByText("Entrega 1: Documento de Requisitos")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: /filtrar por materia/i })).getByRole("button", {
        name: /sistemas distribuidos/i,
      }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("opens a bottom-sheet course filter menu from the mobile filter button and filters events", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    await screen.findByText("Entrega 1: Documento de Requisitos");
    expect(screen.getByText("Laboratorio Raft")).toBeInTheDocument();

    const filterButton = screen.getByRole("button", { name: /filtrar por materia/i });
    expect(filterButton).toHaveAttribute("aria-expanded", "false");

    await user.click(filterButton);

    const dialog = await screen.findByRole("dialog", { name: /filtrar por materia/i });
    expect(filterButton).toHaveAttribute("aria-expanded", "true");

    await user.click(within(dialog).getByRole("button", { name: /sistemas distribuidos/i }));

    expect(screen.queryByRole("dialog", { name: /filtrar por materia/i })).not.toBeInTheDocument();
    expect(screen.getByText("Laboratorio Raft")).toBeInTheDocument();
    expect(screen.queryByText("Entrega 1: Documento de Requisitos")).not.toBeInTheDocument();
  });

  it("provides a direct desktop delete button on calendar event cards", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    await screen.findByText("Entrega 1: Documento de Requisitos");
    const deleteBtn = screen.getByRole("button", {
      name: "Eliminar evento Entrega 1: Documento de Requisitos",
    });
    await user.click(deleteBtn);

    const undoBanner = await screen.findByRole("status", undefined, { timeout: 2000 });
    expect(undoBanner).toHaveTextContent(/Entrega 1: Documento de Requisitos/);
    expect(
      screen.queryByTestId("swipeable-event-assignment-9001@modulo7.ucab.edu.ve"),
    ).not.toBeInTheDocument();
  });
});
