import {
  extractCourseNrcs,
  matchCoursesToScheduleBlocks,
  type CanvasCourse,
  type CustomScheduleBlock,
  type ScheduleBlock,
  type ScheduleCustomization,
  type ScheduleDayOfWeek,
} from "@modulo7/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerSyncEnabled } from "../../lib/ui/preferences/preferencesStore.ts";
import { extractScheduleFromPdfFile } from "./pdfScheduleExtractor.ts";
import {
  localScheduleRepository,
  type ScheduleLocalSnapshot,
} from "./scheduleRepository.ts";
import {
  clearScheduleOptimistically,
  saveCustomBlocksOptimistically,
  saveScheduleCustomizationOptimistically,
  saveScheduleOptimistically,
  SCHEDULE_QUERY_KEY,
} from "./scheduleSync.ts";

const VALID_NRC_PATTERN = /^\d{4,5}$/;
const WEEKS_PER_MONTH = 4;
const WEEKS_PER_SEMESTER = 15;
const ABSENCE_LIMIT_RATIO = 0.25;

export type CourseAbsenceStatus = "no_schedule" | "normal" | "warning" | "exceeded";

export interface CourseAbsenceStats {
  hasSchedule: boolean;
  classesPerWeek: number;
  monthlyClasses: number;
  semesterClasses: number;
  maxAbsences25: number;
  absences: number;
  percentOfSemester: number;
  percentOfLimit: number;
  status: CourseAbsenceStatus;
}

/**
 * Calculates monthly and 15-week semester attendance totals and the fixed 25% absence cap
 * from a course's matched weekly schedule blocks.
 */
export function calculateCourseAbsenceStats(
  course: Pick<CanvasCourse, "id" | "course_code" | "name">,
  scheduleBlocks: readonly ScheduleBlock[] | undefined,
  currentAbsences: number,
): CourseAbsenceStats {
  const safeAbsences = Math.max(0, Math.floor(currentAbsences));
  const blocks = scheduleBlocks ?? [];
  const matched =
    blocks.length > 0 ? matchCoursesToScheduleBlocks([course as CanvasCourse], blocks) : null;
  const classesPerWeek = matched?.matchedBlocks.length ?? 0;

  if (classesPerWeek === 0) {
    return {
      hasSchedule: false,
      classesPerWeek: 0,
      monthlyClasses: 0,
      semesterClasses: 0,
      maxAbsences25: 0,
      absences: safeAbsences,
      percentOfSemester: 0,
      percentOfLimit: 0,
      status: "no_schedule",
    };
  }

  const monthlyClasses = classesPerWeek * WEEKS_PER_MONTH;
  const semesterClasses = classesPerWeek * WEEKS_PER_SEMESTER;
  const maxAbsences25 = Math.floor(semesterClasses * ABSENCE_LIMIT_RATIO);
  const percentOfSemester = (safeAbsences / semesterClasses) * 100;
  const percentOfLimit =
    maxAbsences25 > 0 ? (safeAbsences / maxAbsences25) * 100 : safeAbsences > 0 ? 100 : 0;

  let status: CourseAbsenceStatus = "normal";
  if (safeAbsences > maxAbsences25 || percentOfSemester > ABSENCE_LIMIT_RATIO * 100) {
    status = "exceeded";
  } else if (safeAbsences > 0 && (percentOfSemester >= 18 || safeAbsences >= maxAbsences25 - 1)) {
    status = "warning";
  }

  return {
    hasSchedule: true,
    classesPerWeek,
    monthlyClasses,
    semesterClasses,
    maxAbsences25,
    absences: safeAbsences,
    percentOfSemester,
    percentOfLimit,
    status,
  };
}

/**
 * Resolves a single display NRC for a course.
 * Prefers the NRC from matched local schedule blocks; otherwise falls back to
 * a 4-5 digit NRC extracted from the course code or name.
 */
export function resolveCourseDisplayNrc(
  course: Pick<CanvasCourse, "id" | "course_code" | "name">,
  scheduleBlocks?: readonly ScheduleBlock[],
): string | null {
  if (scheduleBlocks && scheduleBlocks.length > 0) {
    const match = matchCoursesToScheduleBlocks([course as CanvasCourse], scheduleBlocks);
    const matchedNrc = match.matchedBlocks[0]?.nrc;
    if (matchedNrc) {
      return matchedNrc;
    }
  }

  const candidate = extractCourseNrcs(course).find((token) => VALID_NRC_PATTERN.test(token));
  return candidate ?? null;
}

export function useScheduleData() {
  return useQuery<ScheduleLocalSnapshot>({
    queryKey: SCHEDULE_QUERY_KEY,
    queryFn: () => localScheduleRepository.getSnapshot(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useImportSchedulePdfMutation(token: string) {
  const queryClient = useQueryClient();
  const serverSyncEnabled = useServerSyncEnabled();

  return useMutation({
    mutationFn: async (file: File) => {
      const result = await extractScheduleFromPdfFile(file);
      if (!result.ok) {
        throw new Error(result.error);
      }
      const snapshot = await saveScheduleOptimistically({
        blocks: result.blocks,
        meta: result.meta,
        token,
        queryClient,
        serverSyncEnabled,
      });
      return {
        snapshot,
        warnings: result.warnings,
      };
    },
  });
}

export function useClearScheduleMutation(token: string) {
  const queryClient = useQueryClient();
  const serverSyncEnabled = useServerSyncEnabled();

  return useMutation({
    mutationFn: async () =>
      clearScheduleOptimistically({
        token,
        queryClient,
        serverSyncEnabled,
      }),
  });
}

export function useSaveCustomScheduleBlockMutation(token: string) {
  const queryClient = useQueryClient();
  const serverSyncEnabled = useServerSyncEnabled();

  return useMutation({
    mutationFn: async (block: CustomScheduleBlock) => {
      const current = await localScheduleRepository.getSnapshot();
      const existingIndex = current.customBlocks.findIndex((item) => item.id === block.id);
      const nextBlocks = [...current.customBlocks];
      if (existingIndex >= 0) {
        nextBlocks[existingIndex] = block;
      } else {
        nextBlocks.push(block);
      }
      return saveCustomBlocksOptimistically({
        customBlocks: nextBlocks,
        token,
        queryClient,
        serverSyncEnabled,
      });
    },
  });
}

export function useDeleteCustomScheduleBlockMutation(token: string) {
  const queryClient = useQueryClient();
  const serverSyncEnabled = useServerSyncEnabled();

  return useMutation({
    mutationFn: async (blockId: string) => {
      const current = await localScheduleRepository.getSnapshot();
      const nextBlocks = current.customBlocks.filter((item) => item.id !== blockId);
      return saveCustomBlocksOptimistically({
        customBlocks: nextBlocks,
        token,
        queryClient,
        serverSyncEnabled,
      });
    },
  });
}

export function useSaveScheduleCustomizationMutation(token: string) {
  const queryClient = useQueryClient();
  const serverSyncEnabled = useServerSyncEnabled();

  return useMutation({
    mutationFn: async (customization: ScheduleCustomization) =>
      saveScheduleCustomizationOptimistically({
        customization,
        token,
        queryClient,
        serverSyncEnabled,
      }),
  });
}

export interface CurrentScheduleTime {
  dayOfWeek: ScheduleDayOfWeek;
  minutesFromMidnight: number;
}

function readCurrentScheduleTime(): CurrentScheduleTime {
  const now = new Date();
  const jsDay = now.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  const dayOfWeek = (jsDay === 0 ? 7 : jsDay) as ScheduleDayOfWeek;
  return {
    dayOfWeek,
    minutesFromMidnight: now.getHours() * 60 + now.getMinutes(),
  };
}

/**
 * Returns the device's current day of week (1=Mon..7=Sun) and minutes from midnight,
 * updating every 30 seconds and whenever the tab becomes visible again.
 */
export function useCurrentScheduleTime(): CurrentScheduleTime {
  const [current, setCurrent] = useState<CurrentScheduleTime>(() => readCurrentScheduleTime());

  useEffect(() => {
    const refresh = () => {
      setCurrent(readCurrentScheduleTime());
    };
    const intervalId = window.setInterval(refresh, 30_000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return current;
}
