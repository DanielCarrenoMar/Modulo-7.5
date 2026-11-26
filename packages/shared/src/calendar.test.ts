import { describe, expect, it } from "vitest";
import { fixtureAssignmentsByCourse, fixtureCourses } from "./fixtures/canvas.ts";
import {
  assignmentsToCalendarEvents,
  buildGoogleCalendarUrl,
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

  it("generates RFC 5545 compliant ICS content with escaped text and CRLF line endings", () => {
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
    expect(ics).toContain("DTSTART:20261205T035900Z");
    expect(ics).toContain("DTEND:");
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
    expect(ics).toContain("URL:https://modulo7.ucab.edu.ve/courses/101/assignments/9001");
  });

  it("handles empty event arrays and skips invalid event timestamps without NaN", () => {
    const emptyIcs = generateIcsCalendar([]);
    expect(emptyIcs).toContain("BEGIN:VCALENDAR\r\n");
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

  it("builds a valid Google Calendar template URL", () => {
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
    expect(parsed?.searchParams.get("dates")).toMatch(/^20261205T035900Z\/\d{8}T\d{6}Z$/);
    expect(parsed?.searchParams.get("details")).toContain("modulo7.ucab.edu.ve");
  });
});
