import type {
  CanvasAnnouncement,
  CanvasAssignment,
  CanvasCourse,
  CanvasUserColorsResponse,
  CanvasUserProfile,
} from "@modulo7/shared";
import { queryOptions, useQuery } from "@tanstack/react-query";
import {
  createCanvasRepository,
  type CanvasConversation,
} from "../../lib/canvas/canvasRepository.ts";
import { runWithConcurrency } from "../../lib/canvas/requestScheduler.ts";
import { getStoredCourseColors } from "../../lib/ui/preferences/preferencesStore.ts";
import {
  buildWrappedSummary,
  getWrappedWindow,
  selectCandidateCoursesForLastYear,
  type WrappedSummary,
} from "./wrappedMetrics.ts";

export interface WrappedLoadProgress {
  stageLabel: string;
  detailLabel?: string;
  percent: number;
}

const ANNOUNCEMENT_BATCH_SIZE = 10;
const ASSIGNMENT_FETCH_CONCURRENCY = 3;

function formatIsoDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

export async function fetchWrappedSummary(
  token: string,
  options?: {
    now?: Date;
    onProgress?: (progress: WrappedLoadProgress) => void;
  },
): Promise<WrappedSummary> {
  const now = options?.now ?? new Date();
  const onProgress = options?.onProgress;
  const repo = createCanvasRepository(token, { priority: "high" });

  onProgress?.({
    stageLabel: "Conectando con Canvas...",
    detailLabel: "Cargando perfil y materias del último año",
    percent: 10,
  });

  const [profileResult, colorsResult, courses] = await Promise.all([
    repo.getProfile().catch((): CanvasUserProfile | null => null),
    repo.getUserColors().catch((): CanvasUserColorsResponse => ({ custom_colors: {} })),
    repo.getAllCoursesForWrapped(),
  ]);

  const candidateCourses: CanvasCourse[] = selectCandidateCoursesForLastYear(courses, now);
  const totalCourses = candidateCourses.length;

  onProgress?.({
    stageLabel: "Analizando entregas y calificaciones...",
    detailLabel:
      totalCourses > 0
        ? `0 de ${totalCourses} ${totalCourses === 1 ? "materia" : "materias"}`
        : "Sin materias en el último año",
    percent: 25,
  });

  const assignmentsByCourse: Record<number, CanvasAssignment[]> = {};
  let completedCourses = 0;

  await runWithConcurrency(candidateCourses, ASSIGNMENT_FETCH_CONCURRENCY, async (course) => {
    try {
      const assignments = await repo.getCourseAssignments(course.id);
      assignmentsByCourse[course.id] = assignments;
    } catch {
      assignmentsByCourse[course.id] = [];
    } finally {
      completedCourses += 1;
      const fraction = totalCourses > 0 ? completedCourses / totalCourses : 1;
      onProgress?.({
        stageLabel: "Analizando entregas y calificaciones...",
        detailLabel: `${completedCourses} de ${totalCourses} ${
          totalCourses === 1 ? "materia" : "materias"
        }`,
        percent: Math.round(25 + fraction * 50),
      });
    }
  });

  onProgress?.({
    stageLabel: "Recopilando anuncios y mensajes...",
    detailLabel: "Revisando actividad adicional de los últimos 12 meses",
    percent: 82,
  });

  const { windowStartDate, windowEndDate } = getWrappedWindow(now);
  const startDate = formatIsoDateOnly(windowStartDate);
  const endDate = formatIsoDateOnly(windowEndDate);
  const courseIdBatches = chunkArray(
    candidateCourses.map((course) => course.id),
    ANNOUNCEMENT_BATCH_SIZE,
  );

  const [announcementBatches, conversations] = await Promise.all([
    Promise.all(
      courseIdBatches.map((batchIds) =>
        repo
          .getAnnouncementsForCourses(batchIds, { startDate, endDate })
          .catch((): CanvasAnnouncement[] => []),
      ),
    ),
    repo.listConversations().catch((): CanvasConversation[] => []),
  ]);

  const announcements = announcementBatches.flat();

  onProgress?.({
    stageLabel: "Armando tu Wrapped...",
    detailLabel: "Calculando estadísticas y tu arquetipo académico",
    percent: 96,
  });

  const summary = buildWrappedSummary({
    profile: profileResult,
    courses: candidateCourses,
    assignmentsByCourse,
    announcements,
    conversations,
    customColors: colorsResult.custom_colors,
    localColors: getStoredCourseColors(),
    now,
  });

  onProgress?.({
    stageLabel: "¡Listo!",
    percent: 100,
  });

  return summary;
}

export const wrappedQueryKeys = {
  summary: (token: string) => ["wrapped", token, "last-year"] as const,
};

export function wrappedSummaryQueryOptions(
  token: string,
  onProgress?: (progress: WrappedLoadProgress) => void,
) {
  return queryOptions({
    queryKey: wrappedQueryKeys.summary(token),
    queryFn: () => fetchWrappedSummary(token, { onProgress }),
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    retry: 1,
  });
}

export function useWrappedSummary(
  token: string,
  onProgress?: (progress: WrappedLoadProgress) => void,
) {
  return useQuery({
    ...wrappedSummaryQueryOptions(token, onProgress),
    enabled: Boolean(token),
  });
}
