import type { CalendarDeadlineEvent, CanvasAssignment } from "@modulo7/shared";
import { fixtureAssignmentsByCourse, fixtureCourses } from "@modulo7/shared/fixtures";
import { describe, expect, it } from "vitest";
import { detectDueReminders, detectGradeUpdates } from "./gradeMonitor.ts";

describe("grade monitor: idempotent base-20 grade detection and opt-in due reminders", () => {
  const courseNameById = Object.fromEntries(
    fixtureCourses.map((course) => [course.id, course.name]),
  );

  it("detects new graded assignments in base 20 with converted score_statistics and avoids duplicate alerts", () => {
    const assignments = fixtureAssignmentsByCourse[101] ?? [];
    const nowIso = "2026-11-26T12:00:00Z";

    const firstRun = detectGradeUpdates("user-40123", assignments, [], courseNameById, nowIso);

    expect(firstRun.updates).toHaveLength(1);
    const update = firstRun.updates[0];
    if (!update) {
      throw Error("Expected grade update");
    }

    expect(update.assignmentId).toBe(9001);
    expect(update.courseId).toBe(101);
    expect(update.courseName).toBe("Ingeniería de Software II");
    expect(update.scoreBase20).toBeCloseTo(17.5, 5);
    expect(update.scoreLabel).toBe("17.50 / 20");
    expect(update.scoreStatisticsBase20).toEqual({
      min: 9,
      max: 19.6,
      mean: 15.2,
      lowerQ: 13,
      median: 15.6,
      upperQ: 17.6,
    });
    expect(update.body).toContain("17.50 / 20");
    expect(update.body).toContain("15.20");
    expect(update.body).not.toContain("NaN");
    expect(update.body).not.toContain("Infinity");

    // Re-running with the persisted states must be idempotent (0 duplicate notifications)
    const secondRun = detectGradeUpdates(
      "user-40123",
      assignments,
      firstRun.nextStates,
      courseNameById,
      "2026-11-26T12:15:00Z",
    );
    expect(secondRun.updates).toHaveLength(0);

    // Updating the score or graded_at triggers a new notification
    const regradedAssignments: CanvasAssignment[] = assignments.map((assignment) =>
      assignment.id === 9001 && assignment.submission
        ? {
            ...assignment,
            submission: {
              ...assignment.submission,
              score: 92,
              grade: "92",
              graded_at: "2026-11-26T14:00:00Z",
            },
          }
        : assignment,
    );

    const thirdRun = detectGradeUpdates(
      "user-40123",
      regradedAssignments,
      secondRun.nextStates,
      courseNameById,
      "2026-11-26T14:15:00Z",
    );
    expect(thirdRun.updates).toHaveLength(1);
    expect(thirdRun.updates[0]?.scoreBase20).toBeCloseTo(18.4, 5);
    expect(thirdRun.updates[0]?.scoreLabel).toBe("18.40 / 20");
  });

  it("handles zero points_possible or missing score_statistics without NaN or Infinity", () => {
    const passFailAssignment: CanvasAssignment = {
      id: 9101,
      course_id: 102,
      name: "Laboratorio Raft",
      description: null,
      due_at: "2026-12-08T03:59:00Z",
      points_possible: 0,
      grading_type: "pass_fail",
      html_url: "https://modulo7.ucab.edu.ve/courses/102/assignments/9101",
      updated_at: "2026-11-26T10:00:00Z",
      published: true,
      submission: {
        id: 77101,
        assignment_id: 9101,
        score: 0,
        grade: "complete",
        graded_at: "2026-11-26T11:00:00Z",
        submitted_at: "2026-11-25T20:00:00Z",
        workflow_state: "graded",
      },
    };

    const result = detectGradeUpdates(
      "user-40123",
      [passFailAssignment],
      [],
      courseNameById,
      "2026-11-26T12:00:00Z",
    );

    expect(result.updates).toHaveLength(1);
    expect(result.updates[0]?.scoreBase20).toBeNull();
    expect(result.updates[0]?.scoreStatisticsBase20).toBeNull();
    expect(result.updates[0]?.body).not.toContain("NaN");
    expect(result.updates[0]?.body).not.toContain("Infinity");
  });

  it("emits zero due reminders when remindersEnabled is false (opt-in default)", () => {
    const now = Date.parse("2026-12-04T12:00:00Z");
    const events: CalendarDeadlineEvent[] = [
      {
        uid: "assignment-9001@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega 1: Documento de Requisitos",
        dueAt: "2026-12-04T14:00:00Z",
        source: "canvas_assignment",
      },
    ];

    const reminders = detectDueReminders(events, [], {
      now,
      remindersEnabled: false,
      reminderWindowsHours: [24, 6, 2],
    });

    expect(reminders).toEqual([]);
  });

  it("triggers configurable 24h, 6h, and 2h due reminders idempotently and skips overdue events", () => {
    const now = Date.parse("2026-12-04T12:00:00Z");
    const events: CalendarDeadlineEvent[] = [
      {
        uid: "assignment-overdue@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega ya vencida",
        dueAt: "2026-12-04T10:00:00Z",
        source: "canvas_assignment",
      },
      {
        uid: "assignment-2h@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega en 1.5 horas",
        dueAt: "2026-12-04T13:30:00Z",
        source: "canvas_assignment",
      },
      {
        uid: "assignment-6h@modulo7.ucab.edu.ve",
        courseId: 102,
        courseName: "Sistemas Distribuidos",
        title: "Entrega en 5 horas",
        dueAt: "2026-12-04T17:00:00Z",
        source: "canvas_assignment",
      },
      {
        uid: "assignment-24h@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega en 20 horas",
        dueAt: "2026-12-05T08:00:00Z",
        source: "canvas_assignment",
      },
      {
        uid: "assignment-far@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega en 72 horas",
        dueAt: "2026-12-07T12:00:00Z",
        source: "canvas_assignment",
      },
    ];

    const first = detectDueReminders(events, [], {
      now,
      remindersEnabled: true,
      reminderWindowsHours: [24, 6, 2],
    });

    const triggeredUids = first.map((item) => item.eventUid);
    expect(triggeredUids).toContain("assignment-2h@modulo7.ucab.edu.ve");
    expect(triggeredUids).toContain("assignment-6h@modulo7.ucab.edu.ve");
    expect(triggeredUids).toContain("assignment-24h@modulo7.ucab.edu.ve");
    expect(triggeredUids).not.toContain("assignment-overdue@modulo7.ucab.edu.ve");
    expect(triggeredUids).not.toContain("assignment-far@modulo7.ucab.edu.ve");

    // Re-running with sent keys must not duplicate
    const sentKeys = first.map((item) => item.reminderKey);
    const second = detectDueReminders(events, sentKeys, {
      now,
      remindersEnabled: true,
      reminderWindowsHours: [24, 6, 2],
    });
    expect(second).toEqual([]);

    // Respects custom user-selected windows (only 24h)
    const only24h = detectDueReminders(events, [], {
      now,
      remindersEnabled: true,
      reminderWindowsHours: [24],
    });
    expect(only24h.every((item) => item.windowHours === 24)).toBe(true);
  });

  it("triggers 7-day, 3-day, and 1-day due reminders with day labels and skips events beyond 7 days", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const events: CalendarDeadlineEvent[] = [
      {
        uid: "assignment-1d@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega en 12 horas",
        dueAt: "2026-12-02T00:00:00Z",
        source: "canvas_assignment",
      },
      {
        uid: "assignment-3d@modulo7.ucab.edu.ve",
        courseId: 102,
        courseName: "Sistemas Distribuidos",
        title: "Entrega en 2 días",
        dueAt: "2026-12-03T12:00:00Z",
        source: "canvas_assignment",
      },
      {
        uid: "assignment-7d@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega en 6 días",
        dueAt: "2026-12-07T12:00:00Z",
        source: "canvas_assignment",
      },
      {
        uid: "assignment-8d@modulo7.ucab.edu.ve",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega en 8 días",
        dueAt: "2026-12-09T12:00:00Z",
        source: "canvas_assignment",
      },
    ];

    const reminders = detectDueReminders(events, [], {
      now,
      remindersEnabled: true,
      reminderWindowsHours: [168, 72, 24],
    });

    expect(reminders.map((item) => [item.eventUid, item.windowHours])).toEqual([
      ["assignment-1d@modulo7.ucab.edu.ve", 24],
      ["assignment-3d@modulo7.ucab.edu.ve", 72],
      ["assignment-7d@modulo7.ucab.edu.ve", 168],
    ]);
    expect(reminders[0]?.title).toContain("1 día");
    expect(reminders[0]?.body).toContain("1 día");
    expect(reminders[1]?.title).toContain("3 días");
    expect(reminders[1]?.body).toContain("3 días");
    expect(reminders[2]?.title).toContain("7 días");
    expect(reminders[2]?.body).toContain("7 días");
  });
});
