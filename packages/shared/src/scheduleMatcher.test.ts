import { describe, expect, it } from "vitest";
import {
  extractCourseNrcs,
  matchCoursesToScheduleBlocks,
  resolveScheduleTimeForCourseDate,
} from "./scheduleMatcher.ts";
import type { CanvasCourse } from "./types/canvas.ts";
import type { ScheduleBlock } from "./types/domain.ts";

const SAMPLE_BLOCKS: ScheduleBlock[] = [
  {
    id: "16570-1-480-590",
    nrc: "16570",
    courseName: "Inteligencia Artificial: Aprendizaje Automático",
    professor: "Lárez Mata, Jesús José",
    dayOfWeek: 1,
    startTime: "08:00",
    endTime: "09:50",
    startMinutes: 480,
    endMinutes: 590,
    room: "LBDAT",
  },
  {
    id: "17088-4-960-1070",
    nrc: "17088",
    courseName: "Ciberseguridad Ofensiva",
    professor: "Silva Briceño, Romel Felipe",
    dayOfWeek: 4,
    startTime: "16:00",
    endTime: "17:50",
    startMinutes: 960,
    endMinutes: 1070,
    room: "LCIEL",
  },
];

describe("extractCourseNrcs", () => {
  it("prioritizes 5-digit NRCs over 6-digit academic term codes", () => {
    expect(
      extractCourseNrcs({
        course_code: "202715-16570",
        name: "Inteligencia Artificial (16570)",
      }),
    ).toEqual(["16570"]);
  });
});

describe("matchCoursesToScheduleBlocks", () => {
  it("matches by exact NRC first and falls back to normalized course name similarity", () => {
    const courses: CanvasCourse[] = [
      {
        id: 1,
        name: "IA - Aprendizaje Automático",
        course_code: "NRC 16570",
      },
      {
        id: 2,
        name: "Ciberseguridad Ofensiva (202715)",
        course_code: "INF-601",
      },
      {
        id: 3,
        name: "Historia del Arte",
        course_code: "ART-101",
      },
    ];

    const result = matchCoursesToScheduleBlocks(courses, SAMPLE_BLOCKS);
    expect(result.matchedCourseCount).toBe(2);
    expect(result.unmatchedCourses.map((c) => c.id)).toEqual([3]);
    expect(result.matchedBlocks).toHaveLength(2);
    expect(result.matchedBlocks[0]).toMatchObject({
      courseId: 1,
      nrc: "16570",
      matchSource: "nrc",
    });
    expect(result.matchedBlocks[1]).toMatchObject({
      courseId: 2,
      nrc: "17088",
      matchSource: "name",
    });
  });
});

describe("resolveScheduleTimeForCourseDate", () => {
  it("returns exact weekday startTime and earliestStartTime for a matched course", () => {
    const course: CanvasCourse = {
      id: 1,
      name: "Inteligencia Artificial",
      course_code: "16570",
    };

    // 2026-12-21 is Monday (dayOfWeek = 1)
    expect(resolveScheduleTimeForCourseDate(course, "2026-12-21", SAMPLE_BLOCKS)).toEqual({
      exactDayStartTime: "08:00",
      earliestStartTime: "08:00",
    });

    // 2026-12-22 is Tuesday (no class for 16570)
    expect(resolveScheduleTimeForCourseDate(course, "2026-12-22", SAMPLE_BLOCKS)).toEqual({
      exactDayStartTime: null,
      earliestStartTime: "08:00",
    });
  });
});
