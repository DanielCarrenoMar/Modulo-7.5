import { describe, expect, it } from "vitest";
import * as shared from "./index.ts";

interface ExpectedCustomCalendarEvent {
  id: string;
  courseId?: number;
  courseName?: string;
  title: string;
  date: string;
  weightPercent: number | null;
  description?: string;
}

interface ExpectedSharedCalendarEventPayload {
  title: string;
  dueAt: string;
  description?: string;
  weightPercent?: number | null;
  courseId?: number;
  courseName?: string;
}

interface ExpectedSharedCalendarMessagePayload {
  version?: number;
  calendarName?: string;
  events: ExpectedSharedCalendarEventPayload[];
}

const sharedExports = shared as Record<string, unknown>;

describe("S4: CustomCalendarEvent domain helpers without legacy AI evaluation symbols", () => {
  it("exports custom event UID helpers and removes all legacy AI evaluation exports", () => {
    expect(typeof sharedExports.formatCustomEventUid).toBe("function");
    expect(typeof sharedExports.parseCustomEventIdFromUid).toBe("function");
    expect(typeof sharedExports.isCustomEventUid).toBe("function");
    expect(typeof sharedExports.customEventsToCalendarEvents).toBe("function");

    // Zero legacy aliases or symbols allowed in @modulo7/shared
    expect("formatAiEvaluationEventUid" in sharedExports).toBe(false);
    expect("parseAiEvaluationIdFromUid" in sharedExports).toBe(false);
    expect("isAiEvaluationEventUid" in sharedExports).toBe(false);
    expect("aiEvaluationsToCalendarEvents" in sharedExports).toBe(false);
  });

  it("formats, detects, and parses custom event UIDs deterministically", () => {
    const formatCustomEventUid = sharedExports.formatCustomEventUid as (id: string) => string;
    const isCustomEventUid = sharedExports.isCustomEventUid as (uid: string) => boolean;
    const parseCustomEventIdFromUid = sharedExports.parseCustomEventIdFromUid as (
      uid: string,
    ) => string | null;

    const uid = formatCustomEventUid("evt-manual-42");
    expect(uid).toContain("evt-manual-42");
    expect(uid).not.toContain("ai-eval-");
    expect(isCustomEventUid(uid)).toBe(true);
    expect(parseCustomEventIdFromUid(uid)).toBe("evt-manual-42");

    expect(isCustomEventUid("assignment-101@modulo7.ucab.edu.ve")).toBe(false);
    expect(isCustomEventUid("ai-eval-legacy@modulo7.ucab.edu.ve")).toBe(false);
    expect(parseCustomEventIdFromUid("assignment-101@modulo7.ucab.edu.ve")).toBeNull();
  });

  it("converts CustomCalendarEvent records (manual and AI-extracted) into CalendarDeadlineEvent with source 'custom_event'", () => {
    const customEventsToCalendarEvents = sharedExports.customEventsToCalendarEvents as (
      events: readonly ExpectedCustomCalendarEvent[],
      options?: { now?: number; courseColorById?: Readonly<Record<number, string>> },
    ) => Array<{
      uid: string;
      courseId: number;
      courseName: string;
      title: string;
      dueAt: string;
      description?: string;
      weightPercent?: number;
      color?: string;
      source: string;
    }>;

    const now = Date.parse("2026-12-01T12:00:00Z");
    const input: ExpectedCustomCalendarEvent[] = [
      {
        id: "old-custom",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Evento vencido hace 10 días",
        date: "2026-11-20",
        weightPercent: 10,
      },
      {
        id: "manual-1",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega de prototipo",
        date: "2026-12-10",
        weightPercent: 20,
        description: "Subir enlace del repositorio y presentación",
      },
      {
        id: "manual-no-course",
        title: "Reunión de grupo",
        date: "2026-12-08T18:00:00-04:00",
        weightPercent: null,
        description: "Definir alcance del proyecto",
      },
    ];

    const calendarEvents = customEventsToCalendarEvents(input, {
      now,
      courseColorById: { 101: "#2A7F62" },
    });

    expect(calendarEvents).toHaveLength(2);
    expect(calendarEvents.map((event) => event.title)).toEqual([
      "Reunión de grupo",
      "Entrega de prototipo",
    ]);

    const groupMeeting = calendarEvents[0];
    const prototypeDelivery = calendarEvents[1];

    expect(groupMeeting?.source).toBe("custom_event");
    expect(groupMeeting?.weightPercent).toBeUndefined();
    expect(groupMeeting?.description).toBe("Definir alcance del proyecto");

    expect(prototypeDelivery?.source).toBe("custom_event");
    expect(prototypeDelivery?.dueAt).toBe("2026-12-10T00:00:00-04:00");
    expect(prototypeDelivery?.weightPercent).toBe(20);
    expect(prototypeDelivery?.color).toBe("#2A7F62");
    expect(prototypeDelivery?.description).toBe("Subir enlace del repositorio y presentación");
  });
});

describe("S7: Shared calendar structured message serialization and parsing", () => {
  it("exports serializeSharedCalendarMessage and parseSharedCalendarMessage", () => {
    expect(typeof sharedExports.serializeSharedCalendarMessage).toBe("function");
    expect(typeof sharedExports.parseSharedCalendarMessage).toBe("function");
  });

  it("serializes a human-readable summary plus delimited versioned block and round-trips cleanly", () => {
    const serialize = sharedExports.serializeSharedCalendarMessage as (
      payload: ExpectedSharedCalendarMessagePayload,
    ) => string;
    const parse = sharedExports.parseSharedCalendarMessage as (messageBody: string) => {
      version: number;
      calendarName?: string;
      events: ExpectedSharedCalendarEventPayload[];
    } | null;

    const events: ExpectedSharedCalendarEventPayload[] = [
      {
        title: "Parcial 2",
        dueAt: "2026-12-12T00:00:00-04:00",
        description: "Capítulos 4 y 5",
        weightPercent: 25,
        courseId: 101,
        courseName: "Ingeniería de Software II",
      },
      {
        title: "Defensa de Laboratorio",
        dueAt: "2026-12-18T14:00:00-04:00",
        weightPercent: null,
        courseId: 102,
        courseName: "Sistemas Distribuidos",
      },
    ];

    const serialized = serialize({
      calendarName: "Calendario de Ingeniería de Software II",
      events,
    });

    // Human-readable plain-text summary for Canvas web/mobile inbox
    expect(serialized).toContain("Parcial 2");
    expect(serialized).toContain("Defensa de Laboratorio");
    expect(serialized).toContain("Ingeniería de Software II");

    const parsed = parse(serialized);
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBeGreaterThanOrEqual(1);
    expect(parsed?.events).toHaveLength(2);
    expect(parsed?.events[0]).toMatchObject({
      title: "Parcial 2",
      dueAt: "2026-12-12T00:00:00-04:00",
      description: "Capítulos 4 y 5",
      weightPercent: 25,
      courseId: 101,
      courseName: "Ingeniería de Software II",
    });
    expect(parsed?.events[1]).toMatchObject({
      title: "Defensa de Laboratorio",
      dueAt: "2026-12-18T14:00:00-04:00",
      courseId: 102,
      courseName: "Sistemas Distribuidos",
    });
  });

  it("returns null for plain text messages or malformed/unsupported shared calendar blocks", () => {
    const parse = sharedExports.parseSharedCalendarMessage as (messageBody: string) => unknown;

    expect(parse("Hola, ¿a qué hora es la clase mañana?")).toBeNull();
    expect(parse("")).toBeNull();
    expect(parse("---M7-CALENDAR-START---\n{not-valid-json}\n---M7-CALENDAR-END---")).toBeNull();
    expect(
      parse(
        '---M7-CALENDAR-START---\n{"version":999,"events":[{"title":"Future"}]}\n---M7-CALENDAR-END---',
      ),
    ).toBeNull();
  });
});
