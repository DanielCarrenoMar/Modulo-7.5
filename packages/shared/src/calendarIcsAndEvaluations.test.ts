import { describe, expect, it } from "vitest";
import {
  fixtureAssignmentsByCourse,
  fixtureCourses,
  fixtureUserColors,
} from "./fixtures/canvas.ts";
import {
  assignmentsToCalendarEvents,
  customEventsToCalendarEvents,
  filterCalendarEventsByAge,
  generateIcsCalendar,
  mapCourseColorToIcsColor,
  normalizeDateOnlyToUtcMinus4,
  type CalendarDeadlineEvent,
  type CustomCalendarEvent,
} from "./index.ts";

const CSS3_COLOR_NAME_PATTERN = /^[a-z]+$/;

function requireDefined<T>(value: T | undefined, message: string): T {
  if (value === undefined) {
    throw Error(message);
  }
  return value;
}

describe("Shared calendar ICS & AI evaluations: RFC 7986 color mapper, AI evaluations, weightPercent, and 1-week rule", () => {
  const courseNameById = Object.fromEntries(
    fixtureCourses.map((course) => [course.id, course.name]),
  );
  const courseColorById: Record<number, string> = {
    101: fixtureUserColors.custom_colors.course_101 ?? "#2A7F62",
    102: fixtureUserColors.custom_colors.course_102 ?? "#C25E00",
    99: fixtureUserColors.custom_colors.course_99 ?? "#6B46C1",
  };

  it("maps Módulo 7 / Canvas hex course colors to valid RFC 7986 CSS3 color names deterministically", () => {
    const green = mapCourseColorToIcsColor("#2A7F62");
    const orange = mapCourseColorToIcsColor("#C25E00");
    const purple = mapCourseColorToIcsColor("#6B46C1");
    const shortHex = mapCourseColorToIcsColor("#f00");
    const withoutHash = mapCourseColorToIcsColor("2a7f62");

    expect(green).not.toBeNull();
    expect(orange).not.toBeNull();
    expect(purple).not.toBeNull();
    expect(shortHex).not.toBeNull();

    expect(green).toMatch(CSS3_COLOR_NAME_PATTERN);
    expect(orange).toMatch(CSS3_COLOR_NAME_PATTERN);
    expect(purple).toMatch(CSS3_COLOR_NAME_PATTERN);
    expect(shortHex).toMatch(CSS3_COLOR_NAME_PATTERN);

    expect(withoutHash).toBe(green);
    expect(green).not.toBe(orange);
    expect(orange).not.toBe(purple);

    expect(mapCourseColorToIcsColor(null)).toBeNull();
    expect(mapCourseColorToIcsColor(undefined)).toBeNull();
    expect(mapCourseColorToIcsColor("")).toBeNull();
    expect(mapCourseColorToIcsColor("not-a-color")).toBeNull();
  });

  it("supports mapping both the 24 default Google Calendar colors and custom hex colors without errors", () => {
    const samplePaletteHexes = [
      "#7986CB",
      "#33B679",
      "#8E24AA",
      "#E67C73",
      "#F6BF26",
      "#F4511E",
      "#039BE5",
      "#616161",
      "#3F51B5",
      "#0B8043",
      "#D50000",
      "#1B77AD",
      "#B83280",
      "#0E7490",
    ];

    const mapped = samplePaletteHexes.map((hex) => mapCourseColorToIcsColor(hex));
    for (const color of mapped) {
      expect(color).not.toBeNull();
      expect(color).toMatch(CSS3_COLOR_NAME_PATTERN);
    }

    const distinctColors: Record<string, true> = {};
    for (const color of mapped) {
      if (color) {
        distinctColors[color] = true;
      }
    }
    expect(Object.keys(distinctColors).length).toBeGreaterThanOrEqual(8);
  });

  it("attaches course colors to Canvas assignments and emits RFC 7986 COLOR in VEVENT", () => {
    const assignments = [
      ...(fixtureAssignmentsByCourse[101] ?? []),
      ...(fixtureAssignmentsByCourse[102] ?? []),
    ];

    const events = assignmentsToCalendarEvents(assignments, courseNameById, {
      now: Date.parse("2026-11-26T12:00:00Z"),
      courseColorById,
    });

    const first = requireDefined(events[0], "Expected first event");
    expect(first.color).toBe("#2A7F62");

    const ics = generateIcsCalendar(events, {
      dtStamp: "2026-11-26T12:00:00Z",
    });

    const colorLines = ics.split("\r\n").filter((line) => line.startsWith("COLOR:"));
    expect(colorLines.length).toBe(events.length);

    const expectedGreen = mapCourseColorToIcsColor("#2A7F62");
    const expectedOrange = mapCourseColorToIcsColor("#C25E00");
    expect(ics).toContain(`COLOR:${expectedGreen}\r\n`);
    expect(ics).toContain(`COLOR:${expectedOrange}\r\n`);
  });

  it("converts custom events with optional weightPercent and excludes events older than 1 week", () => {
    const now = Date.parse("2026-11-26T12:00:00Z");
    const customEvents: CustomCalendarEvent[] = [
      {
        id: "eval-old",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Quiz vencido hace 10 días",
        date: "2026-11-16T12:00:00Z",
        weightPercent: 10,
        description: "Evaluación antigua",
      },
      {
        id: "eval-recent",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Parcial 1",
        date: "2026-11-22T12:00:00Z",
        weightPercent: 30,
        description: "Tema 1 y 2",
      },
      {
        id: "eval-future-weighted",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Proyecto Final",
        date: "2027-01-15T23:59:00Z",
        weightPercent: 35,
      },
      {
        id: "eval-future-unweighted",
        courseId: 102,
        courseName: "Sistemas Distribuidos",
        title: "Defensa de Laboratorio",
        date: "2026-12-12T15:00:00Z",
        weightPercent: null,
      },
    ];

    const events = customEventsToCalendarEvents(customEvents, {
      now,
      courseColorById,
    });

    expect(events.map((event) => event.title)).toEqual([
      "Parcial 1",
      "Defensa de Laboratorio",
      "Proyecto Final",
    ]);

    const parcial = requireDefined(events[0], "Expected Parcial 1");
    expect(parcial.source).toBe("custom_event");
    expect(parcial.weightPercent).toBe(30);
    expect(parcial.color).toBe("#2A7F62");

    const defensa = requireDefined(events[1], "Expected Defensa de Laboratorio");
    expect(defensa.weightPercent).toBeUndefined();
    expect(defensa.color).toBe("#C25E00");

    const ics = generateIcsCalendar(events, {
      dtStamp: "2026-11-26T12:00:00Z",
      now,
    });

    expect(ics).toContain("SUMMARY:Parcial 1 (Ingeniería de Software II) [30%]\r\n");
    expect(ics).toContain("SUMMARY:Proyecto Final (Ingeniería de Software II) [35%]\r\n");
    expect(ics).toContain("SUMMARY:Defensa de Laboratorio (Sistemas Distribuidos)\r\n");
    expect(ics).not.toContain("Quiz vencido hace 10 días");
    expect(ics).toContain(`COLOR:${mapCourseColorToIcsColor("#2A7F62")}`);
  });

  it("filters mixed Canvas and AI calendar events older than 1 week via filterCalendarEventsByAge and generateIcsCalendar", () => {
    const now = Date.parse("2026-11-26T12:00:00Z");
    const mixedEvents: CalendarDeadlineEvent[] = [
      {
        uid: "assignment-old@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega antigua (8 días)",
        dueAt: "2026-11-18T12:00:00Z",
        source: "canvas_assignment",
        color: "#2A7F62",
      },
      {
        uid: "custom-event-old@modulo7.ucab.edu.ve",
        courseId: 102,
        courseName: "Sistemas Distribuidos",
        title: "Evaluación IA antigua (9 días)",
        dueAt: "2026-11-17T12:00:00Z",
        source: "custom_event",
        weightPercent: 15,
        color: "#C25E00",
      },
      {
        uid: "custom-event-valid@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Exposición Final",
        dueAt: "2026-12-02T14:00:00Z",
        source: "custom_event",
        weightPercent: 25,
        color: "#2A7F62",
      },
    ];

    const filtered = filterCalendarEventsByAge(mixedEvents, { now });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.title).toBe("Exposición Final");

    const ics = generateIcsCalendar(mixedEvents, {
      dtStamp: "2026-11-26T12:00:00Z",
      now,
    });
    expect(ics).toContain("Exposición Final");
    expect(ics).not.toContain("Entrega antigua (8 días)");
    expect(ics).not.toContain("Evaluación IA antigua (9 días)");
  });

  it("normalizes date-only custom event dates (YYYY-MM-DD) to 00:00 UTC-4", () => {
    expect(normalizeDateOnlyToUtcMinus4("2026-12-10")).toBe("2026-12-10T00:00:00-04:00");
    expect(normalizeDateOnlyToUtcMinus4("2026-12-10T15:00:00Z")).toBe("2026-12-10T15:00:00Z");

    const now = Date.parse("2026-12-01T12:00:00Z");
    const customEvents: CustomCalendarEvent[] = [
      {
        id: "eval-date-only",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Parcial 2",
        date: "2026-12-10",
        weightPercent: 25,
      },
    ];

    const events = customEventsToCalendarEvents(customEvents, { now });
    expect(events).toHaveLength(1);
    expect(events[0]?.dueAt).toBe("2026-12-10T00:00:00-04:00");
    expect(Date.parse(events[0]!.dueAt)).toBe(Date.parse("2026-12-10T04:00:00.000Z"));
  });
});
