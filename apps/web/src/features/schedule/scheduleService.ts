import {
  extractCourseNrcs,
  matchCoursesToScheduleBlocks,
  type CanvasCourse,
  type ScheduleBlock,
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
  saveScheduleOptimistically,
  SCHEDULE_QUERY_KEY,
} from "./scheduleSync.ts";

const VALID_NRC_PATTERN = /^\d{4,5}$/;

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
