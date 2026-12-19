import type { CanvasAnnouncement, CanvasAssignment, CanvasCourse } from "@modulo7/shared";
import { describe, expect, it } from "vitest";
import type { CanvasConversation } from "../../lib/canvas/canvasRepository.ts";
import {
  buildWrappedSummary,
  formatLeadTimeMargin,
  selectCandidateCoursesForLastYear,
} from "./wrappedMetrics.ts";

const NOW = new Date("2026-12-18T18:00:00.000Z");

describe("wrappedMetrics", () => {
  it("filters out courses that ended well before the last 365 days or are deleted", () => {
    const courses: CanvasCourse[] = [
      {
        id: 1,
        name: "Curso Actual",
        course_code: "INF-401",
        workflow_state: "available",
        is_favorite: true,
        term: {
          id: 202625,
          name: "2026-25",
          start_at: "2026-09-15T00:00:00Z",
          end_at: "2027-02-15T00:00:00Z",
        },
      },
      {
        id: 2,
        name: "Semestre Pasado Reciente",
        course_code: "INF-301",
        workflow_state: "completed",
        term: {
          id: 202615,
          name: "2026-15",
          start_at: "2026-03-10T00:00:00Z",
          end_at: "2026-07-30T00:00:00Z",
        },
      },
      {
        id: 3,
        name: "Curso Muy Viejo (2023)",
        course_code: "INF-101",
        workflow_state: "completed",
        term: {
          id: 202315,
          name: "2023-15",
          start_at: "2023-03-01T00:00:00Z",
          end_at: "2023-07-30T00:00:00Z",
        },
      },
      {
        id: 4,
        name: "Curso Eliminado",
        course_code: "DEL-001",
        workflow_state: "deleted",
      },
    ];

    const candidates = selectCandidateCoursesForLastYear(courses, NOW);
    expect(candidates.map((course) => course.id)).toEqual([1, 2]);
  });

  it("computes last-year submissions, base-20 grades, peak month, clutch timing, and ignores older records", () => {
    const courses: CanvasCourse[] = [
      {
        id: 101,
        name: "Ingeniería de Software II",
        course_code: "INF-4210",
        workflow_state: "available",
        is_favorite: true,
        term: {
          id: 202625,
          name: "2026-25",
          start_at: "2026-09-15T00:00:00Z",
          end_at: "2027-02-15T00:00:00Z",
        },
      },
      {
        id: 102,
        name: "Sistemas Distribuidos",
        course_code: "INF-4320",
        workflow_state: "available",
        is_favorite: true,
        term: {
          id: 202615,
          name: "2026-15",
          start_at: "2026-03-15T00:00:00Z",
          end_at: "2026-08-01T00:00:00Z",
        },
      },
    ];

    const assignmentsByCourse: Record<number, CanvasAssignment[]> = {
      101: [
        {
          id: 1,
          course_id: 101,
          name: "Entrega 1 SRS",
          description: null,
          due_at: "2026-11-10T23:59:00Z",
          points_possible: 100,
          html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/1",
          updated_at: "2026-11-10T23:45:00Z",
          submission: {
            id: 11,
            assignment_id: 1,
            score: 95,
            grade: "95",
            graded_at: "2026-11-12T15:00:00Z",
            submitted_at: "2026-11-10T23:45:00Z", // 14 min before due!
            workflow_state: "graded",
            late: false,
          },
          score_statistics: { min: 50, max: 98, mean: 78 },
        },
        {
          id: 2,
          course_id: 101,
          name: "Quiz Arquitectura",
          description: null,
          due_at: "2026-11-18T20:00:00Z",
          points_possible: 20,
          is_quiz_assignment: true,
          html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/2",
          updated_at: "2026-11-16T20:00:00Z",
          submission: {
            id: 12,
            assignment_id: 2,
            score: 18,
            grade: "18",
            graded_at: "2026-11-18T12:00:00Z",
            submitted_at: "2026-11-16T20:00:00Z", // Monday next week, 2 days before due
            workflow_state: "graded",
            late: false,
          },
          score_statistics: { min: 10, max: 20, mean: 15 },
        },
        {
          id: 3,
          course_id: 101,
          name: "Entrega Antigua (fuera del último año)",
          description: null,
          due_at: "2024-06-01T23:59:00Z",
          points_possible: 20,
          html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/3",
          updated_at: "2024-06-01T23:00:00Z",
          submission: {
            id: 13,
            assignment_id: 3,
            score: 10,
            grade: "10",
            graded_at: "2024-06-03T12:00:00Z",
            submitted_at: "2024-06-01T20:00:00Z",
            workflow_state: "graded",
            late: false,
          },
        },
      ],
      102: [
        {
          id: 4,
          course_id: 102,
          name: "Laboratorio Raft",
          description: null,
          due_at: "2026-05-20T18:00:00Z",
          points_possible: 20,
          html_url: "https://modulo7.ucab.edu.ve/courses/102/assignments/4",
          updated_at: "2026-05-21T10:00:00Z",
          submission: {
            id: 14,
            assignment_id: 4,
            score: 19,
            grade: "19",
            graded_at: "2026-05-22T10:00:00Z",
            submitted_at: "2026-05-20T20:00:00Z", // late
            workflow_state: "graded",
            late: true,
          },
        },
      ],
    };

    const announcements: CanvasAnnouncement[] = [
      {
        id: 3001,
        title: "Anuncio reciente",
        message: "<p>Hola</p>",
        posted_at: "2026-11-20T15:00:00Z",
        context_code: "course_101",
      },
      {
        id: 3002,
        title: "Anuncio viejo",
        message: "<p>Viejo</p>",
        posted_at: "2024-05-01T15:00:00Z",
        context_code: "course_101",
      },
    ];

    const conversations: CanvasConversation[] = [
      {
        id: 501,
        workflow_state: "read",
        last_message_at: "2026-10-12T10:00:00Z",
        message_count: 6,
      },
      {
        id: 502,
        workflow_state: "read",
        last_message_at: "2024-02-01T10:00:00Z",
        message_count: 15,
      },
    ];

    const summary = buildWrappedSummary({
      profile: { id: 40123, name: "Andrea Pérez", short_name: "Andrea" },
      courses,
      assignmentsByCourse,
      announcements,
      conversations,
      customColors: { course_101: "#2A7F62", course_102: "#C25E00" },
      now: NOW,
    });

    expect(summary.studentShortName).toBe("Andrea");
    expect(summary.coursesCount).toBe(2);
    expect(summary.terms).toEqual(["2026-15", "2026-25"]);
    expect(summary.totalSubmissions).toBe(3);
    expect(summary.totalQuizzesCompleted).toBe(1);
    expect(summary.onTimeCount).toBe(2);
    expect(summary.lateCount).toBe(1);
    expect(summary.onTimeRate).toBe(67);
    expect(summary.gradedCount).toBe(3);
    // (19 + 18 + 19) / 3 = 18.666...
    expect(summary.averageBase20).toBeCloseTo(18.666, 2);
    expect(summary.highGradesCount).toBe(3);
    expect(summary.beatClassMeanCount).toBe(2);
    expect(summary.beatClassMeanTotal).toBe(2);
    expect(summary.bestEvaluation?.assignmentName).toBe("Entrega 1 SRS");
    expect(summary.bestEvaluation?.scoreBase20).toBeCloseTo(19, 2);
    expect(summary.closestToDeadline?.assignmentName).toBe("Entrega 1 SRS");
    expect(summary.closestToDeadline?.formattedMargin).toBe("14 min antes");
    expect(summary.earliestSubmission?.assignmentName).toBe("Quiz Arquitectura");
    expect(summary.peakMonth?.key).toBe("2026-11");
    expect(summary.peakMonth?.submissions).toBe(2);
    expect(summary.longestActiveWeekStreak).toBe(2);
    expect(summary.announcementsCount).toBe(1);
    expect(summary.conversationsCount).toBe(1);
    expect(summary.messagesExchangedCount).toBe(6);
    expect(summary.topCourses[0]?.id).toBe(101);
    expect(summary.topCourses[0]?.color).toBe("#2A7F62");
    expect(summary.archetype.id).toBe("honor-scholar");
  });

  it("handles an empty year gracefully with the campus-explorer archetype", () => {
    const summary = buildWrappedSummary({
      profile: null,
      courses: [],
      assignmentsByCourse: {},
      announcements: [],
      conversations: [],
      now: NOW,
    });

    expect(summary.coursesCount).toBe(0);
    expect(summary.totalSubmissions).toBe(0);
    expect(summary.averageBase20).toBeNull();
    expect(summary.peakMonth).toBeNull();
    expect(summary.archetype.id).toBe("campus-explorer");
    expect(summary.hasActivity).toBe(false);
  });

  it("formats lead-time margins in minutes, hours, and days", () => {
    expect(formatLeadTimeMargin(12)).toBe("12 min antes");
    expect(formatLeadTimeMargin(90)).toBe("1 h 30 min antes");
    expect(formatLeadTimeMargin(60 * 24 * 3 + 120)).toBe("3 días y 2 h antes");
  });
});
