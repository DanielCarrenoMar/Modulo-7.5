import { describe, expect, it } from "vitest";
import { fixtureAssignmentsByCourse, fixtureCourses } from "./fixtures/canvas.ts";
import {
  assignmentsToCalendarEvents,
  buildGoogleCalendarUrl,
  buildIcsDataUrl,
  customEventsToCalendarEvents,
  extractHtmlAttachments,
  findDuplicateExtractedEventTombstones,
  formatCalendarAttachmentsLabel,
  formatCalendarCardDueDate,
  formatCalendarDaysRemaining,
  formatCalendarDueDate,
  formatUtcMinus4DateInput,
  formatUtcMinus4TimeInput,
  generateIcsCalendar,
  getCalendarDaysRemaining,
  groupCalendarEventsByWeek,
  mergeCustomCalendarEvents,
  prependCalendarDaysRemaining,
  resolveNewerCustomEvent,
  type CalendarDeadlineEvent,
  type CanvasAssignment,
  type CustomCalendarEvent,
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
      now: Date.parse("2026-11-26T12:00:00Z"),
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
      "Entrega 1: Documento de Requisitos 25% Ingeniería de Software II",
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

    const dataUrl = buildIcsDataUrl([event], {
      dtStamp: "2026-11-26T12:00:00Z",
      now: Date.parse("2026-11-26T12:00:00Z"),
    });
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
      {
        dtStamp: "2026-11-26T12:00:00Z",
        now: Date.parse("2026-11-26T12:00:00Z"),
      },
    );

    expect(ics).toContain("PRODID:-//Modulo 7//Calendario de Entregas//ES\r\n");
    const encoder = new TextEncoder();
    for (const line of ics.split("\r\n")) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    const unfolded = ics.replaceAll("\r\n ", "");
    expect(unfolded).toContain(`DESCRIPTION:${longDescription}`);
  });

  it("computes and formats UTC-4 calendar days remaining", () => {
    // 2026-12-01 19:00 UTC-4 (23:00 UTC)
    const now = Date.parse("2026-12-01T19:00:00-04:00");

    expect(formatUtcMinus4DateInput("2026-12-05T03:59:00Z")).toBe("2026-12-04");
    expect(getCalendarDaysRemaining("2026-12-01T23:59:00-04:00", now)).toBe(0);
    expect(formatCalendarDaysRemaining(0)).toBe("Hoy");

    expect(getCalendarDaysRemaining("2026-12-02T00:00:00-04:00", now)).toBe(1);
    expect(formatCalendarDaysRemaining(1)).toBe("Mañana");

    expect(getCalendarDaysRemaining("2026-12-06T12:00:00-04:00", now)).toBe(5);
    expect(formatCalendarDaysRemaining(5)).toBe("En 5 días");

    expect(getCalendarDaysRemaining("2026-11-30T12:00:00-04:00", now)).toBe(-1);
    expect(formatCalendarDaysRemaining(-1)).toBe("Venció hace 1 día");

    expect(getCalendarDaysRemaining("2026-11-28T12:00:00-04:00", now)).toBe(-3);
    expect(formatCalendarDaysRemaining(-3)).toBe("Venció hace 3 días");

    expect(prependCalendarDaysRemaining("Mié 2 dic", "2026-12-02T00:00:00-04:00", now)).toBe(
      "Mañana · Mié 2 dic",
    );
    expect(prependCalendarDaysRemaining("Dom 6 dic", "2026-12-06T12:00:00-04:00", now)).toBe(
      "En 5 días · Dom 6 dic",
    );
    expect(prependCalendarDaysRemaining("Mar 1 dic", "2026-12-01T23:59:00-04:00", now)).toBe(
      "Hoy · Mar 1 dic",
    );
  });

  it("groups calendar events by Monday-based week separators", () => {
    // Tuesday 2026-12-01 in UTC-4 (Monday of this week is 2026-11-30)
    const now = Date.parse("2026-12-01T10:00:00-04:00");
    const makeEvent = (uid: string, dueAt: string): CalendarDeadlineEvent => ({
      uid,
      courseId: 101,
      courseName: "Curso",
      title: uid,
      dueAt,
      source: "canvas_assignment",
    });

    const groups = groupCalendarEventsByWeek(
      [
        makeEvent("e1", "2026-12-02T12:00:00-04:00"), // Wed -> Esta semana (Mon Nov 30)
        makeEvent("e2", "2026-12-06T23:59:00-04:00"), // Sun -> Esta semana (Mon Nov 30)
        makeEvent("e3", "2026-12-07T00:00:00-04:00"), // Mon -> Próxima semana (Mon Dec 7)
        makeEvent("e4", "2026-12-13T18:00:00-04:00"), // Sun -> Próxima semana (Mon Dec 7)
        makeEvent("e5", "2026-12-17T12:00:00-04:00"), // Thu -> Semana del 14 de diciembre
        makeEvent("e6", "2027-01-06T12:00:00-04:00"), // Wed -> Semana del 4 de enero de 2027
      ],
      now,
    );

    expect(groups.map((g) => ({ key: g.key, label: g.label, count: g.events.length }))).toEqual([
      { key: "2026-11-30", label: "Esta semana", count: 2 },
      { key: "2026-12-07", label: "Próxima semana", count: 2 },
      { key: "2026-12-14", label: "Semana del 14 de diciembre", count: 1 },
      { key: "2027-01-04", label: "Semana del 4 de enero de 2027", count: 1 },
    ]);
  });

  it("resolves newer custom events by updatedAt/deletedAt and skips tombstones", () => {
    const legacy: CustomCalendarEvent = {
      id: "ev-1",
      title: "Legacy",
      date: "2026-12-10",
      weightPercent: null,
    };
    const older: CustomCalendarEvent = {
      id: "ev-1",
      title: "Older",
      date: "2026-12-10",
      weightPercent: 10,
      updatedAt: "2026-12-10T10:00:00.000Z",
    };
    const newer: CustomCalendarEvent = {
      id: "ev-1",
      title: "Newer",
      date: "2026-12-11",
      weightPercent: 20,
      updatedAt: "2026-12-10T12:00:00.000Z",
    };
    const deletedLater: CustomCalendarEvent = {
      ...newer,
      updatedAt: "2026-12-10T13:00:00.000Z",
      deletedAt: "2026-12-10T13:00:00.000Z",
    };
    const editedAfterDelete: CustomCalendarEvent = {
      ...newer,
      title: "Resurrected",
      updatedAt: "2026-12-10T14:00:00.000Z",
      deletedAt: null,
    };

    expect(resolveNewerCustomEvent(legacy, older)).toEqual(older);
    expect(resolveNewerCustomEvent(older, legacy)).toEqual(older);
    expect(resolveNewerCustomEvent(older, newer)).toEqual(newer);
    expect(resolveNewerCustomEvent(newer, older)).toEqual(newer);
    expect(resolveNewerCustomEvent(newer, deletedLater)).toEqual(deletedLater);
    expect(resolveNewerCustomEvent(deletedLater, editedAfterDelete)).toEqual(editedAfterDelete);

    const merged = mergeCustomCalendarEvents([older], [deletedLater]);
    expect(merged).toEqual([deletedLater]);
    expect(
      customEventsToCalendarEvents(merged, { now: Date.parse("2026-12-10T00:00:00.000Z") }),
    ).toEqual([]);
  });

  it("formats due dates with weekday first, date second, and omits time when unconfigured", () => {
    const dateOnly = formatCalendarDueDate("2026-12-15");
    expect(dateOnly).toMatch(/^Martes/i);
    expect(dateOnly).toContain("15/12/2026");
    expect(dateOnly).not.toMatch(/vence/i);
    expect(dateOnly).not.toMatch(/12:00|00:00|a\.\s*m\.|p\.\s*m\./i);

    const midnightUtcMinus4 = formatCalendarDueDate("2026-12-15T00:00:00-04:00");
    expect(midnightUtcMinus4).toBe(dateOnly);

    const withTime = formatCalendarDueDate("2026-12-15T14:30:00-04:00");
    expect(withTime).toMatch(/^Martes/i);
    expect(withTime).toContain("15/12/2026");
    expect(withTime).toMatch(/2:30/);
    expect(withTime).not.toMatch(/vence/i);

    expect(formatUtcMinus4TimeInput("2026-12-15")).toBe("");
    expect(formatUtcMinus4TimeInput("2026-12-15T00:00:00-04:00")).toBe("");
    expect(formatUtcMinus4TimeInput("2026-12-15T14:30:00-04:00")).toBe("14:30");
  });

  it("formats concise card due dates and extracts HTML file attachments while decoding entities", () => {
    expect(formatCalendarCardDueDate("2026-12-19T23:59:00-04:00")).toBe("Sáb 19 dic • 11:59 PM");
    expect(formatCalendarCardDueDate("2026-12-15")).toBe("Mar 15 dic");
    expect(formatCalendarCardDueDate("2026-12-16T14:30:00-04:00")).toBe("Mié 16 dic • 2:30 PM");

    const pdfHtml =
      '<p>Buenas Noches: Adjunto Guía&nbsp;&nbsp;<a class="instructure_file_link" title="Practica Nro. 3.pdf" href="https://modulo7.ucab.edu.ve/courses/101/files/456?wrap=1">Practica Nro. 3.pdf</a></p>';
    expect(extractHtmlAttachments(pdfHtml)).toEqual({ total: 1, pdfCount: 1 });
    expect(formatCalendarAttachmentsLabel({ total: 1, pdfCount: 1 })).toBe("1 PDF adjunto");
    expect(formatCalendarAttachmentsLabel({ total: 2, pdfCount: 2 })).toBe("2 PDFs adjuntos");
    expect(formatCalendarAttachmentsLabel({ total: 1, pdfCount: 0 })).toBe("1 archivo adjunto");
    expect(formatCalendarAttachmentsLabel({ total: 2, pdfCount: 1 })).toBe("2 archivos adjuntos");

    const events = assignmentsToCalendarEvents(
      [
        {
          id: 9950,
          course_id: 101,
          name: "Informe Práctica Nro. 3",
          description: pdfHtml,
          due_at: "2026-12-19T23:59:00-04:00",
          points_possible: 20,
          html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9950",
          updated_at: "2026-12-10T00:00:00Z",
          published: true,
        },
      ],
      courseNameById,
      { now: Date.parse("2026-12-18T12:00:00-04:00") },
    );

    expect(events[0]?.attachments).toEqual({ total: 1, pdfCount: 1 });
    expect(events[0]?.description).not.toContain("&nbsp;");
  });

  it("finds monotonic soft-delete tombstones for duplicate active extracted events without touching manual or distinct events", () => {
    const events: CustomCalendarEvent[] = [
      {
        id: "3496-file-363275-1-tall2",
        courseId: 3496,
        courseName: "Investigación de Operaciones.",
        title: "Tall2 ultra waza",
        date: "2027-01-07T14:00:00-04:00",
        weightPercent: 10,
        description: "Tall2",
        fileOrigin: "file-363275",
        updatedAt: "2026-12-27T18:00:00.000Z",
        deletedAt: null,
      },
      {
        id: "3496-file-363275-1-taller-2-pronostico-y-regresion",
        courseId: 3496,
        courseName: "Investigación de Operaciones.",
        title: "Taller 2: Pronóstico y Regresión",
        date: "2027-01-07T14:00:00-04:00",
        weightPercent: 10,
        description: "Taller 2 sobre Pronóstico y Regresión.",
        fileOrigin: "file-363275",
        updatedAt: "2026-12-27T17:00:00.000Z",
        deletedAt: null,
      },
      // Tie in updatedAt -> richer description wins
      {
        id: "3625-file-386183-1-entrega-de-proyecto-de-pfi-revis",
        courseId: 3625,
        courseName: "Desarrollo de Software.",
        title: "Entrega de Proyecto de PFI",
        date: "2027-01-08T14:00:00-04:00",
        weightPercent: 30,
        description: "Semana 15",
        fileOrigin: "file-386183",
        updatedAt: "2026-12-27T16:00:00.000Z",
        deletedAt: null,
      },
      {
        id: "3625-file-386183-1-entrega-de-proyecto-pfi",
        courseId: 3625,
        courseName: "Desarrollo de Software.",
        title: "Entrega de Proyecto PFI",
        date: "2027-01-08T14:00:00-04:00",
        weightPercent: 30,
        description: "Semana 15: Entrega de Proyecto de PFI, revisión y entrega de notas.",
        fileOrigin: "file-386183",
        updatedAt: "2026-12-27T16:00:00.000Z",
        deletedAt: null,
      },
      // Manual events on the same day should never be deduplicated
      {
        id: "manual-1",
        courseId: 3625,
        title: "Estudiar",
        date: "2027-01-08T10:00:00-04:00",
        weightPercent: 30,
        fileOrigin: null,
        updatedAt: "2026-12-27T16:00:00.000Z",
        deletedAt: null,
      },
      {
        id: "manual-2",
        courseId: 3625,
        title: "Repasar",
        date: "2027-01-08T12:00:00-04:00",
        weightPercent: 30,
        fileOrigin: null,
        updatedAt: "2026-12-27T16:05:00.000Z",
        deletedAt: null,
      },
    ];

    const nowMillis = Date.parse("2026-12-27T19:00:00.000Z");
    const tombstones = findDuplicateExtractedEventTombstones(events, nowMillis);

    expect(tombstones.map((t) => t.id)).toEqual([
      "3496-file-363275-1-taller-2-pronostico-y-regresion",
      "3625-file-386183-1-entrega-de-proyecto-de-pfi-revis",
    ]);
    for (const tombstone of tombstones) {
      expect(tombstone.deletedAt).toBe("2026-12-27T19:00:00.000Z");
      expect(tombstone.updatedAt).toBe("2026-12-27T19:00:00.000Z");
    }

    // Running again after merging tombstones is idempotent
    const merged = mergeCustomCalendarEvents(events, tombstones);
    expect(findDuplicateExtractedEventTombstones(merged, nowMillis + 1000)).toEqual([]);
  });
});
