import { fixtureAssignmentsByCourse } from "@modulo7/shared/fixtures";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { authenticateWithPat, setupIcsDownloadCapture } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

function findSingleIcsButtonForEvent(titleText: string): HTMLElement {
  const titleNode = screen.getByText(titleText);
  let current: HTMLElement | null = titleNode.parentElement;

  while (current && current !== document.body) {
    const actions = Array.from(current.querySelectorAll("button, a")).filter((el) => {
      const label = `${el.textContent ?? ""} ${el.getAttribute("aria-label") ?? ""}`;
      return /\.ics|calendario|exportar/i.test(label) && !/google/i.test(label);
    });
    if (actions.length === 1 && actions[0]) {
      return actions[0] as HTMLElement;
    }
    current = current.parentElement;
  }

  throw Error(`Could not locate single-event .ics export button for "${titleText}"`);
}

describe("deadlines calendar, Google Calendar links, and .ics export", () => {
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

  it("provides direct Google Calendar links and downloads valid .ics for all or a single event", async () => {
    const user = userEvent.setup();
    const capture = setupIcsDownloadCapture();

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /calendario/i }));
      await screen.findByText("Entrega 1: Documento de Requisitos");

      const googleLinks = screen
        .getAllByRole("link", { name: /google/i })
        .map((link) => link.getAttribute("href") ?? "");
      expect(googleLinks.length).toBeGreaterThanOrEqual(3);
      const firstGoogleUrl = URL.parse(googleLinks[0] ?? "");
      expect(firstGoogleUrl?.origin).toBe("https://calendar.google.com");
      expect(firstGoogleUrl?.searchParams.get("action")).toBe("TEMPLATE");
      expect(firstGoogleUrl?.searchParams.get("text")).toContain(
        "Entrega 1: Documento de Requisitos",
      );
      expect(firstGoogleUrl?.searchParams.get("dates")).toContain("20261205T035900Z");

      await user.click(
        screen.getByRole("button", { name: /descargar.*\.ics|exportar.*\.ics|todas/i }),
      );
      const allExport = await capture.getDownloadedIcs();
      expect(allExport.content).toContain("BEGIN:VCALENDAR");
      expect(allExport.content).toContain("VERSION:2.0");
      expect(allExport.content).toContain("END:VCALENDAR");
      expect(allExport.content.match(/BEGIN:VEVENT/g)).toHaveLength(3);
      expect(allExport.content).toContain("Entrega 1: Documento de Requisitos");
      expect(allExport.content).toContain("Laboratorio Raft");
      expect(allExport.content).toContain("Parcial 1 (Supervisado)");

      const singleButton = findSingleIcsButtonForEvent("Entrega 1: Documento de Requisitos");
      await user.click(singleButton);
      const singleExport = await capture.getDownloadedIcs();
      expect(singleExport.content.match(/BEGIN:VEVENT/g)).toHaveLength(1);
      expect(singleExport.content).toContain("Entrega 1: Documento de Requisitos");
      expect(singleExport.content).not.toContain("Laboratorio Raft");
    } finally {
      capture.restore();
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
