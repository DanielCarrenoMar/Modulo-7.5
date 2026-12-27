import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCHEDULE_CUSTOMIZATION,
  hasDisallowedImagePayload,
  sanitizeCustomScheduleBlock,
  sanitizeCustomScheduleBlocks,
  sanitizeScheduleCustomization,
} from "./scheduleCustomization.ts";

describe("scheduleCustomization", () => {
  it("falls back to defaults for invalid or missing customization values", () => {
    const result = sanitizeScheduleCustomization({
      canvasTheme: "invalid_theme",
      blockStyle: 123,
      fieldVisibility: {
        showRoom: false,
        showProfessor: "yes",
      },
    });

    expect(result.canvasTheme).toBe(DEFAULT_SCHEDULE_CUSTOMIZATION.canvasTheme);
    expect(result.blockStyle).toBe(DEFAULT_SCHEDULE_CUSTOMIZATION.blockStyle);
    expect(result.fieldVisibility.showRoom).toBe(false);
    expect(result.fieldVisibility.showProfessor).toBe(true);
    expect(result.fieldVisibility.showNrc).toBe(true);
    expect(result.fieldVisibility.showCompactRoom).toBe(true);
  });

  it("accepts dotted as a valid block style", () => {
    const result = sanitizeScheduleCustomization({ blockStyle: "dotted" });
    expect(result.blockStyle).toBe("dotted");
  });

  it("detects disallowed image or external URL payloads", () => {
    expect(hasDisallowedImagePayload({ bg: "data:image/svg+xml;base64,PHN2Zz4=" })).toBe(true);
    expect(hasDisallowedImagePayload({ note: "https://example.com/pic.png" })).toBe(true);
    expect(hasDisallowedImagePayload({ canvasTheme: "dark_themed" })).toBe(false);
  });

  it("validates and deduplicates custom schedule blocks", () => {
    const valid = sanitizeCustomScheduleBlock({
      id: "custom-1",
      title: "Tutorías",
      dayOfWeek: 2,
      startTime: "14:00",
      endTime: "15:30",
      startMinutes: 840,
      endMinutes: 930,
      room: "A2-301",
      secondaryText: "Repaso",
      color: "#3B82F6",
    });
    expect(valid).not.toBeNull();
    expect(valid?.room).toBe("A2-301");

    expect(
      sanitizeCustomScheduleBlock({
        id: "bad-time",
        title: "Invalid",
        dayOfWeek: 1,
        startTime: "16:00",
        endTime: "15:00",
        startMinutes: 960,
        endMinutes: 900,
      }),
    ).toBeNull();

    const list = sanitizeCustomScheduleBlocks([
      valid,
      valid,
      {
        id: "bad-img",
        title: "https://evil.test/x.png",
        dayOfWeek: 1,
        startTime: "08:00",
        endTime: "09:00",
      },
    ]);
    expect(list).toHaveLength(1);
  });
});
