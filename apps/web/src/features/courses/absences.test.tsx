import type { ScheduleBlock } from "@modulo7/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as canvasSession from "../../lib/auth/canvasSession.ts";
import * as pushApi from "../../lib/platform/pushApi.ts";
import { clearActiveDatabaseForTests } from "../../lib/sync/db.ts";
import * as preferencesStore from "../../lib/ui/preferences/preferencesStore.ts";
import { calculateCourseAbsenceStats } from "../schedule/scheduleService.ts";
import { localScheduleRepository } from "../schedule/scheduleRepository.ts";
import {
  adjustCourseAbsenceCount,
  getCourseAbsence,
  setCourseAbsenceCount,
  syncCourseAbsencesWithWorker,
} from "./absencesRepository.ts";
import { CourseAbsencesModal } from "./component/CourseAbsencesModal.tsx";

const TWO_PER_WEEK_BLOCKS: ScheduleBlock[] = [
  {
    id: "16570-1-480-590",
    nrc: "16570",
    courseName: "Inteligencia Artificial",
    professor: "Profesor A",
    dayOfWeek: 1,
    startTime: "08:00",
    endTime: "09:50",
    startMinutes: 480,
    endMinutes: 590,
    room: "LBDAT",
  },
  {
    id: "16570-3-480-590",
    nrc: "16570",
    courseName: "Inteligencia Artificial",
    professor: "Profesor A",
    dayOfWeek: 3,
    startTime: "08:00",
    endTime: "09:50",
    startMinutes: 480,
    endMinutes: 590,
    room: "LBDAT",
  },
];

describe("absencesRepository", () => {
  beforeEach(async () => {
    await clearActiveDatabaseForTests();
  });

  it("persists absence count and never goes below zero", async () => {
    expect((await getCourseAbsence(101)).count).toBe(0);
    expect((await adjustCourseAbsenceCount(101, -1)).count).toBe(0);
    expect((await adjustCourseAbsenceCount(101, 2)).count).toBe(2);
    expect((await adjustCourseAbsenceCount(101, -1)).count).toBe(1);
    expect((await getCourseAbsence(101)).count).toBe(1);
    expect((await adjustCourseAbsenceCount(101, -5)).count).toBe(0);
  });

  it("skips remote sync when server sync is disabled", async () => {
    vi.spyOn(canvasSession, "getStoredPat").mockReturnValue("test-pat");
    vi.spyOn(preferencesStore, "getStoredServerSyncEnabled").mockReturnValue(false);
    const getSpy = vi.spyOn(pushApi, "getGlobalStateFromWorker");

    await expect(syncCourseAbsencesWithWorker()).resolves.toBeNull();
    expect(getSpy).not.toHaveBeenCalled();
  });

  it("merges local and remote absences with last-write-wins when server sync is enabled", async () => {
    vi.spyOn(canvasSession, "getStoredPat").mockReturnValue("test-pat");
    vi.spyOn(preferencesStore, "getStoredServerSyncEnabled").mockReturnValue(true);

    await setCourseAbsenceCount(101, 2);
    const local101 = await getCourseAbsence(101);
    const olderIso = new Date(Date.parse(local101.updatedAt) - 60_000).toISOString();
    const newerIso = new Date(Date.parse(local101.updatedAt) + 60_000).toISOString();

    vi.spyOn(pushApi, "getGlobalStateFromWorker").mockResolvedValue({
      ok: true,
      synced: true,
      state: {
        courseAbsences: {
          "101": { count: 9, updatedAt: olderIso },
          "202": { count: 4, updatedAt: newerIso },
        },
      },
    });
    const putSpy = vi.spyOn(pushApi, "updateGlobalStateOnWorker").mockResolvedValue({
      ok: true,
      synced: true,
    });

    const merged = await syncCourseAbsencesWithWorker();
    expect(merged?.["101"]?.count).toBe(2);
    expect(merged?.["202"]?.count).toBe(4);
    expect((await getCourseAbsence(202)).count).toBe(4);
    expect(putSpy).toHaveBeenCalledWith("test-pat", {
      courseAbsences: expect.objectContaining({
        "101": expect.objectContaining({ count: 2 }),
        "202": expect.objectContaining({ count: 4 }),
      }),
    });
  });
});

describe("calculateCourseAbsenceStats", () => {
  const course = { id: 101, name: "Inteligencia Artificial", course_code: "16570" };

  it("returns no_schedule when the course has no matching blocks", () => {
    expect(calculateCourseAbsenceStats(course, [], 2)).toMatchObject({
      hasSchedule: false,
      status: "no_schedule",
      absences: 2,
    });
  });

  it("calculates monthly, 15-week semester, 25% cap, and statuses correctly", () => {
    // 2 classes/week => 8/month, 30/semester, max 25% = Math.floor(7.5) = 7
    expect(calculateCourseAbsenceStats(course, TWO_PER_WEEK_BLOCKS, 2)).toMatchObject({
      hasSchedule: true,
      classesPerWeek: 2,
      monthlyClasses: 8,
      semesterClasses: 30,
      maxAbsences25: 7,
      absences: 2,
      status: "normal",
    });

    expect(calculateCourseAbsenceStats(course, TWO_PER_WEEK_BLOCKS, 6).status).toBe("warning");
    expect(calculateCourseAbsenceStats(course, TWO_PER_WEEK_BLOCKS, 8).status).toBe("exceeded");
  });
});

describe("CourseAbsencesModal", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearActiveDatabaseForTests();
  });

  function renderModal(course = { id: 101, name: "Inteligencia Artificial", course_code: "16570" }) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <CourseAbsencesModal
            courseId={course.id}
            courseName={course.name}
            course={course}
            onClose={() => undefined}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("shows schedule warning when no blocks exist and updates counter", async () => {
    renderModal();
    expect(await screen.findByText(/no tiene bloques en tu horario local/i)).toBeInTheDocument();
    expect(screen.getByTestId("course-absences-count")).toHaveTextContent("0");

    fireEvent.click(screen.getByRole("button", { name: "Sumar una falta" }));
    await waitFor(() => {
      expect(screen.getByTestId("course-absences-count")).toHaveTextContent("1");
    });

    fireEvent.click(screen.getByRole("button", { name: "Restar una falta" }));
    await waitFor(() => {
      expect(screen.getByTestId("course-absences-count")).toHaveTextContent("0");
    });
    expect(screen.getByRole("button", { name: "Restar una falta" })).toBeDisabled();
  });

  it("displays monthly, 15-week totals, and 25% cap when schedule is loaded", async () => {
    await localScheduleRepository.save(TWO_PER_WEEK_BLOCKS, {
      fileName: "horario.pdf",
      importedAt: "2026-12-23T00:00:00.000Z",
      totalBlocks: 2,
      uniqueNrcs: 1,
      pageCount: 1,
    });

    renderModal();
    expect(await screen.findByText(/Máximo: 7 faltas/i)).toBeInTheDocument();
    expect(screen.getByText(/0% de las clases/i)).toBeInTheDocument();
    expect(screen.queryByText(/Dentro del límite/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Límite del 25%/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Mes \(4 sem\.\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/inasistencias registradas/i)).not.toBeInTheDocument();
  });
});
