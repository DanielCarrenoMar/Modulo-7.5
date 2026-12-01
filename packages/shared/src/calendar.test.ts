import { describe, expect, it } from "vitest";
import { fixtureAssignmentsByCourse, fixtureCourses } from "./fixtures/canvas.ts";
import {
  assignmentsToCalendarEvents,
  buildGoogleCalendarUrl,
  buildIcsDataUrl,
  generateIcsCalendar,
  type CalendarDeadlineEvent,
  type CanvasAssignment,
} from "./index.ts";

function requireDefined<T>(value: T | undefined, message: string): T {
  if (value === undefined) {
    throw Error(message);
  }
  return value;
}

describe("calendar deadlines, ICS generation, and Google Calendar links", () => {
  const courseNameById = Object.fromEntries(
    fixtureCourses.map((course) => [course.id, course.name]),
  );

  it("converts published fixture assignments with valid due_at sorted chronologically", () => {
    const baseAssignments = [
      ...(fixtureAssignmentsByCourse[101] ?? []),
      ...(fixtureAssignmentsByCourse[102] ?? []),
    ];
    const extraAssignments: CanvasAssignment[] = [
      {
        id: 9901,
        course_id: 101,
        name: "Sin fecha límite",
        description: null,
        due_at: null,
        points_possible: 20,
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9901",
        updated_at: "2026-11-20T00:00:00Z",
        published: true,
      },
      {
        id: 9902,
        course_id: 101,
        name: "Borrador oculto",
        description: null,
        due_at: "2026-12-01T12:00:00Z",
        points_possible: 20,
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9902",
        updated_at: "2026-11-20T00:00:00Z",
        published: false,
      },
      {
        id: 9903,
        course_id: 101,
        name: "Fecha inválida",
        description: null,
        due_at: "not-a-valid-date",
        points_possible: 20,
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9903",
        updated_at: "2026-11-20T00:00:00Z",
        published: true,
      },
    ];

    const events = assignmentsToCalendarEvents(
      [...baseAssignments, ...extraAssignments],
      courseNameById,
      { now: Date.parse("2026-11-26T12:00:00Z") },
    );

    expect(events).toHaveLength(3);
    const first = requireDefined(events[0], "Expected first event");
    const second = requireDefined(events[1], "Expected second event");
    const third = requireDefined(events[2], "Expected third event");

    expect(first.title).toBe("Entrega 1: Documento de Requisitos");
    expect(first.courseId).toBe(101);
    expect(first.courseName).toBe("Ingeniería de Software II");
    expect(first.dueAt).toBe("2026-12-05T03:59:00Z");
    expect(first.source).toBe("canvas_assignment");
    expect(first.description).toBe("Subir el documento SRS en formato PDF.");
    expect(second.title).toBe("Laboratorio Raft");
    expect(third.title).toBe("Parcial 1 (Supervisado)");
  });

  it("excludes assignments expired more than one week ago while keeping recent overdue and future ones", () => {
    const now = Date.parse("2026-11-26T12:00:00Z");
    const assignments: CanvasAssignment[] = [
      {
        id: 9910,
        course_id: 101,
        name: "Vencida hace 8 días",
        description: null,
        due_at: "2026-11-18T12:00:00Z",
        points_possible: 20,
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9910",
        updated_at: "2026-11-10T00:00:00Z",
        published: true,
      },
      {
        id: 9911,
        course_id: 101,
        name: "Vencida hace 7 días y 1 ms",
        description: null,
        due_at: "2026-11-19T11:59:59.999Z",
        points_possible: 20,
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9911",
        updated_at: "2026-11-10T00:00:00Z",
        published: true,
      },
      {
        id: 9912,
        course_id: 101,
        name: "Vencida hace exactamente 7 días",
        description: null,
        due_at: "2026-11-19T12:00:00Z",
        points_possible: 20,
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9912",
        updated_at: "2026-11-10T00:00:00Z",
        published: true,
      },
      {
        id: 9913,
        course_id: 101,
        name: "Vencida hace 3 días",
        description: null,
        due_at: "2026-11-23T12:00:00Z",
        points_possible: 20,
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9913",
        updated_at: "2026-11-10T00:00:00Z",
        published: true,
      },
      {
        id: 9914,
        course_id: 101,
        name: "Entrega futura",
        description: null,
        due_at: "2026-12-01T12:00:00Z",
        points_possible: 20,
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9914",
        updated_at: "2026-11-10T00:00:00Z",
        published: true,
      },
    ];

    const events = assignmentsToCalendarEvents(assignments, courseNameById, { now });

    expect(events.map((event) => event.title)).toEqual([
      "Vencida hace exactamente 7 días",
      "Vencida hace 3 días",
      "Entrega futura",
    ]);
  });

  it("generates RFC 5545 compliant all-day ICS content with escaped text and CRLF line endings", () => {
    const events: CalendarDeadlineEvent[] = [
      {
        uid: "assignment-9001@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega 1, Parte A; SRS\\Final",
        dueAt: "2026-12-05T03:59:00Z",
        description: "Línea 1; con coma, y barra\\\nLínea 2",
        url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9001",
        source: "canvas_assignment",
      },
    ];

    const ics = generateIcsCalendar(events, {
      calendarName: "Módulo 7 — Entregas",
      dtStamp: "2026-11-26T12:00:00Z",
    });

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
    expect(ics).toContain("\r\nVERSION:2.0\r\n");
    expect(ics).toMatch(/PRODID:.*m[oó]dulo\s*7/i);
    expect(ics).toContain("\r\nCALSCALE:GREGORIAN\r\n");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics.match(/END:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain("UID:assignment-9001@modulo7.ucab.edu.ve");
    expect(ics).toContain("DTSTAMP:20261126T120000Z");
    expect(ics).toMatch(/DTSTART;VALUE=DATE:\d{8}\r\n/);
    expect(ics).toMatch(/DTEND;VALUE=DATE:\d{8}\r\n/);
    expect(ics).not.toContain("DTSTART:2026");
    const summaryLine = requireDefined(
      ics.split("\r\n").find((line) => line.startsWith("SUMMARY:")),
      "Expected SUMMARY line in ICS output",
    );
    expect(summaryLine).toContain("Entrega 1\\, Parte A\\; SRS\\\\Final");
    expect(summaryLine).toContain("Ingeniería de Software II");

    const descriptionLine = requireDefined(
      ics.split("\r\n").find((line) => line.startsWith("DESCRIPTION:")),
      "Expected DESCRIPTION line in ICS output",
    );
    expect(descriptionLine).toContain("Línea 1\\; con coma\\, y barra\\\\\\nLínea 2");
    expect(descriptionLine).not.toContain("Abrir en Módulo 7");
    expect(ics).toContain("URL:https://modulo7.ucab.edu.ve/courses/101/assignments/9001");
  });

  it("handles empty event arrays and skips invalid event timestamps without NaN", () => {
    const emptyIcs = generateIcsCalendar([]);
    expect(emptyIcs).toContain("BEGIN:VCALENDAR\r\n");
    expect(emptyIcs).toContain("NAME:Modulo 7.5\r\n");
    expect(emptyIcs).toContain("X-WR-CALNAME:Modulo 7.5\r\n");
    expect(emptyIcs).toContain("END:VCALENDAR");
    expect(emptyIcs).not.toContain("BEGIN:VEVENT");

    const withInvalid = generateIcsCalendar([
      {
        uid: "bad-event",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Evento corrupto",
        dueAt: "invalid-date",
        source: "canvas_assignment",
      },
    ]);
    expect(withInvalid).not.toContain("NaN");
    expect(withInvalid).not.toContain("BEGIN:VEVENT");
  });

  it("builds a valid all-day Google Calendar template URL without 'Abrir en Módulo 7'", () => {
    const event: CalendarDeadlineEvent = {
      uid: "assignment-9001@modulo7.ucab.edu.ve",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Entrega 1: Documento de Requisitos",
      dueAt: "2026-12-05T03:59:00Z",
      description: "Subir el documento SRS en formato PDF.",
      url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9001",
      source: "canvas_assignment",
    };

    const rawUrl = buildGoogleCalendarUrl(event);
    const parsed = URL.parse(rawUrl);

    expect(parsed).not.toBeNull();
    expect(parsed?.origin).toBe("https://calendar.google.com");
    expect(parsed?.pathname).toBe("/calendar/render");
    expect(parsed?.searchParams.get("action")).toBe("TEMPLATE");
    expect(parsed?.searchParams.get("text")).toContain("Entrega 1: Documento de Requisitos");
    expect(parsed?.searchParams.get("text")).toContain("Ingeniería de Software II");
    expect(parsed?.searchParams.get("dates")).toMatch(/^\d{8}\/\d{8}$/);
    expect(parsed?.searchParams.get("details")).toBe("Subir el documento SRS en formato PDF.");
    expect(parsed?.searchParams.get("details")).not.toContain("Abrir en Módulo 7");
    expect(parsed?.searchParams.get("details")).not.toContain("modulo7.ucab.edu.ve");

    const weightedUrl = URL.parse(
      buildGoogleCalendarUrl({
        ...event,
        weightPercent: 25,
      }),
    );
    expect(weightedUrl?.searchParams.get("text")).toBe(
      "Entrega 1: Documento de Requisitos — Ingeniería de Software II [25%]",
    );
  });

  it("builds a valid data:text/calendar URI for native calendar apps", () => {
    const event: CalendarDeadlineEvent = {
      uid: "assignment-9001@modulo7.ucab.edu.ve",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Entrega 1: Documento de Requisitos",
      dueAt: "2026-12-05T03:59:00Z",
      source: "canvas_assignment",
    };

    const dataUrl = buildIcsDataUrl([event], { dtStamp: "2026-11-26T12:00:00Z" });
    expect(dataUrl.startsWith("data:text/calendar;charset=utf-8,")).toBe(true);
    const decoded = decodeURIComponent(dataUrl.slice("data:text/calendar;charset=utf-8,".length));
    expect(decoded).toContain("BEGIN:VCALENDAR");
    expect(decoded).toContain("BEGIN:VEVENT");
    expect(decoded).toContain("Entrega 1: Documento de Requisitos");
  });

  it("folds lines exceeding 75 UTF-8 octets with CRLF+space and emits ASCII PRODID", () => {
    const longDescription = "Descripción muy extensa con acentos áéíóú y detalles técnicos "
      .repeat(4)
      .trim();
    const ics = generateIcsCalendar(
      [
        {
          uid: "assignment-fold@modulo7.ucab.edu.ve",
          courseId: 101,
          courseName: "Ingeniería de Software II",
          title: "Entrega con descripción extensa",
          dueAt: "2026-12-05T03:59:00Z",
          description: longDescription,
          source: "canvas_assignment",
        },
      ],
      { dtStamp: "2026-11-26T12:00:00Z" },
    );

    expect(ics).toContain("PRODID:-//Modulo 7//Calendario de Entregas//ES\r\n");
    const encoder = new TextEncoder();
    for (const line of ics.split("\r\n")) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    const unfolded = ics.replaceAll("\r\n ", "");
    expect(unfolded).toContain(`DESCRIPTION:${longDescription}`);
  });
});
