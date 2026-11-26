import { fixtureAssignmentsByCourse } from "@modulo7/shared/fixtures";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { authenticateWithPat, setupIcsDownloadCapture } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

function findAddToCalendarActionForEvent(titleText: string): HTMLElement {
  const titleNode = screen.getByText(titleText);
  let current: HTMLElement | null = titleNode.parentElement;

  while (current && current !== document.body) {
    const actions = Array.from(current.querySelectorAll("button, a")).filter((el) => {
      const label = `${el.textContent ?? ""} ${el.getAttribute("aria-label") ?? ""}`;
      return /agregar al calendario/i.test(label);
    });
    if (actions.length === 1 && actions[0]) {
      return actions[0] as HTMLElement;
    }
    current = current.parentElement;
  }

  throw Error(`Could not locate "Agregar al calendario" action for "${titleText}"`);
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

  it("renders a single add-to-calendar button per event without export or Google-only buttons", async () => {
    const user = userEvent.setup();
    const capture = setupIcsDownloadCapture();

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /calendario/i }));
      await screen.findByText("Entrega 1: Documento de Requisitos");

      expect(screen.queryByRole("button", { name: /exportar/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /google/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /guardar.*\.ics/i })).not.toBeInTheDocument();

      const addButtons = screen.getAllByRole("button", { name: /agregar al calendario/i });
      expect(addButtons).toHaveLength(3);

      const singleButton = findAddToCalendarActionForEvent("Entrega 1: Documento de Requisitos");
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
    } finally {
      capture.restore();
    }
  });

  it("uses the direct Google Calendar link on Android devices so App Links opens the calendar app", async () => {
    const user = userEvent.setup();
    const restoreUserAgent = mockUserAgent(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
    );

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /calendario/i }));
      await screen.findByText("Entrega 1: Documento de Requisitos");

      const action = findAddToCalendarActionForEvent("Entrega 1: Documento de Requisitos");
      expect(action.tagName).toBe("A");
      expect(action.getAttribute("target")).toBe("_blank");
      expect(action.getAttribute("rel")).toBe("noopener noreferrer");

      const parsedUrl = URL.parse(action.getAttribute("href") ?? "");
      expect(parsedUrl?.origin).toBe("https://calendar.google.com");
      expect(parsedUrl?.searchParams.get("action")).toBe("TEMPLATE");
      expect(parsedUrl?.searchParams.get("text")).toContain("Entrega 1: Documento de Requisitos");
      expect(parsedUrl?.searchParams.get("dates")).toMatch(/^\d{8}\/\d{8}$/);
      expect(parsedUrl?.searchParams.get("details")).not.toContain("Abrir en Módulo 7");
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

      const action = findAddToCalendarActionForEvent("Entrega 1: Documento de Requisitos");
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
});
