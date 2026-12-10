import { describe, expect, it } from "vitest";
import {
  formatCustomEventUid,
  isCustomEventUid,
  parseCustomEventIdFromUid,
  parseSharedCalendarMessage,
  serializeSharedCalendarMessage,
  type SharedCalendarEventPayload,
} from "./index.ts";

describe("S4: CustomCalendarEvent UID helpers", () => {
  it("formats, detects, and parses custom event UIDs deterministically", () => {
    const uid = formatCustomEventUid("evt-manual-42");
    expect(uid).toBe("custom-event-evt-manual-42@modulo7.ucab.edu.ve");
    expect(isCustomEventUid(uid)).toBe(true);
    expect(parseCustomEventIdFromUid(uid)).toBe("evt-manual-42");

    expect(isCustomEventUid("assignment-101@modulo7.ucab.edu.ve")).toBe(false);
    expect(isCustomEventUid("ai-eval-legacy@modulo7.ucab.edu.ve")).toBe(false);
    expect(parseCustomEventIdFromUid("assignment-101@modulo7.ucab.edu.ve")).toBeNull();
  });
});

describe("S7: Shared calendar structured message serialization and parsing", () => {
  it("serializes a human-readable summary plus delimited versioned block and round-trips cleanly", () => {
    const events: SharedCalendarEventPayload[] = [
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

    const serialized = serializeSharedCalendarMessage({
      calendarName: "Calendario de Ingeniería de Software II",
      events,
    });

    // Human-readable plain-text summary for Canvas web/mobile inbox
    expect(serialized).toContain("Parcial 2");
    expect(serialized).toContain("Defensa de Laboratorio");
    expect(serialized).toContain("Ingeniería de Software II");

    const parsed = parseSharedCalendarMessage(serialized);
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
    expect(parseSharedCalendarMessage("Hola, ¿a qué hora es la clase mañana?")).toBeNull();
    expect(parseSharedCalendarMessage("")).toBeNull();
    expect(
      parseSharedCalendarMessage(
        "---M7-CALENDAR-START---\n{not-valid-json}\n---M7-CALENDAR-END---",
      ),
    ).toBeNull();
    expect(
      parseSharedCalendarMessage(
        '---M7-CALENDAR-START---\n{"version":999,"events":[{"title":"Future"}]}\n---M7-CALENDAR-END---',
      ),
    ).toBeNull();
  });
});
