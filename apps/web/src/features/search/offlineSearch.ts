import { classifyModuleItem, type CanvasCourseUser } from "@modulo7/shared";
import MiniSearch from "minisearch";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import {
  getStoredAssignmentsForCourses,
  getStoredFavoriteCourses,
  getStoredFilesForCourses,
  getStoredModulesForCourses,
  getStoredPagesForCourses,
  getStoredPeopleForCourses,
} from "../../lib/sync/db.ts";
import { getStoredOfflineSyncEnabled } from "../../lib/ui/preferences/preferencesStore.ts";
import { syncFavoriteCoursesOffline } from "../../lib/sync/offlineSync.ts";

export type OfflineSearchKind =
  | "course"
  | "file"
  | "evaluation"
  | "assignment"
  | "person"
  | "module"
  | "page";

export interface OfflineSearchDocument {
  id: string;
  kind: OfflineSearchKind;
  title: string;
  subtitle: string;
  body: string;
  courseId: number;
  courseName: string;
  courseIds?: number[];
  courseNames?: string[];
  href: string;
  externalUrl?: string;
  person?: CanvasCourseUser;
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function stripHtmlTags(html: string | null | undefined): string {
  if (!html) {
    return "";
  }
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface LoadOfflineSearchDocumentsOptions {
  onProgress?: (sourceLabel: string) => void;
}

export async function loadOfflineSearchDocuments(
  token: string,
  options?: LoadOfflineSearchDocumentsOptions,
): Promise<OfflineSearchDocument[]> {
  const reportProgress = options?.onProgress;
  reportProgress?.("Buscando en materias...");

  let favoriteCourses = await getStoredFavoriteCourses();

  if (getNavigatorOnline() && token && getStoredOfflineSyncEnabled()) {
    reportProgress?.("Sincronizando materias favoritas...");
    await syncFavoriteCoursesOffline(token);
    favoriteCourses = await getStoredFavoriteCourses();
  }

  if (favoriteCourses.length === 0) {
    return [];
  }

  const courseIds = favoriteCourses.map((course) => course.id);
  const courseNameById: Record<number, string> = {};
  for (const course of favoriteCourses) {
    courseNameById[course.id] = course.name;
  }

  reportProgress?.("Buscando en archivos locales...");
  const [files, assignments, modules, pages, people] = await Promise.all([
    getStoredFilesForCourses(courseIds).then((result) => {
      reportProgress?.("Buscando en tareas y evaluaciones...");
      return result;
    }),
    getStoredAssignmentsForCourses(courseIds).then((result) => {
      reportProgress?.("Buscando en módulos...");
      return result;
    }),
    getStoredModulesForCourses(courseIds).then((result) => {
      reportProgress?.("Buscando en páginas...");
      return result;
    }),
    getStoredPagesForCourses(courseIds).then((result) => {
      reportProgress?.("Buscando en personas...");
      return result;
    }),
    getStoredPeopleForCourses(courseIds),
  ]);

  reportProgress?.("Indexando resultados...");

  const docs: OfflineSearchDocument[] = [];
  const indexedPageKeys: Record<string, true> = {};
  const indexedQuizTitles: Record<string, true> = {};

  for (const course of favoriteCourses) {
    docs.push({
      id: `course:${course.id}`,
      kind: "course",
      title: course.name,
      subtitle: `${course.course_code}${course.term?.name ? ` • ${course.term.name}` : ""}`,
      body: stripHtmlTags(course.syllabus_body),
      courseId: course.id,
      courseName: course.name,
      href: `/courses/${course.id}`,
    });
  }

  for (const file of files) {
    const courseName = courseNameById[file.courseId] ?? `Curso ${file.courseId}`;
    docs.push({
      id: `file:${file.courseId}:${file.id}`,
      kind: "file",
      title: file.display_name,
      subtitle: courseName,
      body: file.filename,
      courseId: file.courseId,
      courseName,
      href: `/courses/${file.courseId}/files/${file.id}`,
    });
  }

  for (const assignment of assignments) {
    const courseName = courseNameById[assignment.course_id] ?? `Curso ${assignment.course_id}`;
    const isEvaluation = Boolean(assignment.is_quiz_assignment);
    if (isEvaluation) {
      indexedQuizTitles[`${assignment.course_id}:${assignment.name.toLowerCase()}`] = true;
    }
    docs.push({
      id: `assignment:${assignment.course_id}:${assignment.id}`,
      kind: isEvaluation ? "evaluation" : "assignment",
      title: assignment.name,
      subtitle: courseName,
      body: stripHtmlTags(assignment.description),
      courseId: assignment.course_id,
      courseName,
      href: `/courses/${assignment.course_id}/assignments/${assignment.id}`,
    });
  }

  for (const page of pages) {
    const courseName = courseNameById[page.courseId] ?? `Curso ${page.courseId}`;
    indexedPageKeys[`${page.courseId}:${page.url}`] = true;
    docs.push({
      id: `page:${page.courseId}:${page.url}`,
      kind: "page",
      title: page.title,
      subtitle: courseName,
      body: stripHtmlTags(page.body),
      courseId: page.courseId,
      courseName,
      href: `/courses/${page.courseId}/pages/${encodeURIComponent(page.url)}`,
    });
  }

  for (const courseModule of modules) {
    const courseName = courseNameById[courseModule.courseId] ?? `Curso ${courseModule.courseId}`;
    docs.push({
      id: `module:${courseModule.courseId}:${courseModule.id}`,
      kind: "module",
      title: courseModule.name,
      subtitle: courseName,
      body: (courseModule.items ?? []).map((item) => item.title).join(" "),
      courseId: courseModule.courseId,
      courseName,
      href: `/courses/${courseModule.courseId}/modules`,
    });

    for (const item of courseModule.items ?? []) {
      if (item.type === "Page" && item.page_url) {
        const pageKey = `${courseModule.courseId}:${item.page_url}`;
        if (!indexedPageKeys[pageKey]) {
          indexedPageKeys[pageKey] = true;
          docs.push({
            id: `page:${pageKey}`,
            kind: "page",
            title: item.title,
            subtitle: courseName,
            body: courseModule.name,
            courseId: courseModule.courseId,
            courseName,
            href: `/courses/${courseModule.courseId}/pages/${encodeURIComponent(item.page_url)}`,
          });
        }
      } else if (item.type === "Quiz") {
        const quizKey = `${courseModule.courseId}:${item.title.toLowerCase()}`;
        if (!indexedQuizTitles[quizKey]) {
          indexedQuizTitles[quizKey] = true;
          const action = classifyModuleItem(item, courseModule.courseId);
          docs.push({
            id: `quiz:${courseModule.courseId}:${item.id}`,
            kind: "evaluation",
            title: item.title,
            subtitle: courseName,
            body: courseModule.name,
            courseId: courseModule.courseId,
            courseName,
            href: `/courses/${courseModule.courseId}/modules`,
            externalUrl: action.kind === "external_quiz" ? action.url : undefined,
          });
        }
      }
    }
  }

  const peopleById = new Map<
    number,
    {
      person: CanvasCourseUser;
      courseIds: number[];
      courseNames: string[];
    }
  >();

  for (const person of people) {
    const courseName = courseNameById[person.courseId] ?? `Curso ${person.courseId}`;
    const existing = peopleById.get(person.id);
    if (!existing) {
      peopleById.set(person.id, {
        person: {
          id: person.id,
          name: person.name,
          short_name: person.short_name,
          sortable_name: person.sortable_name,
          avatar_url: person.avatar_url,
          email: person.email,
          bio: person.bio,
          registered_in_app: person.registered_in_app,
          enrollments: [...(person.enrollments ?? [])],
        },
        courseIds: [person.courseId],
        courseNames: [courseName],
      });
      continue;
    }

    if (!existing.courseIds.includes(person.courseId)) {
      existing.courseIds.push(person.courseId);
      existing.courseNames.push(courseName);
    }
    if (!existing.person.short_name && person.short_name) {
      existing.person.short_name = person.short_name;
    }
    if (!existing.person.sortable_name && person.sortable_name) {
      existing.person.sortable_name = person.sortable_name;
    }
    if (!existing.person.avatar_url && person.avatar_url) {
      existing.person.avatar_url = person.avatar_url;
    }
    if (!existing.person.email && person.email) {
      existing.person.email = person.email;
    }
    if (!existing.person.bio && person.bio) {
      existing.person.bio = person.bio;
    }
    if (person.registered_in_app) {
      existing.person.registered_in_app = true;
    }
    if (person.enrollments && person.enrollments.length > 0) {
      const prevEnrollments = existing.person.enrollments ?? [];
      existing.person.enrollments = [...prevEnrollments, ...person.enrollments];
    }
  }

  for (const entry of peopleById.values()) {
    const courseNamesLabel = entry.courseNames.join(" • ");
    docs.push({
      id: `person:${entry.person.id}`,
      kind: "person",
      title: entry.person.name,
      subtitle: courseNamesLabel,
      body: `${entry.person.short_name ?? ""} ${entry.person.email ?? ""}`.trim(),
      courseId: entry.courseIds[0] ?? 0,
      courseName: entry.courseNames.join(", "),
      courseIds: entry.courseIds,
      courseNames: entry.courseNames,
      href: `/people/${entry.person.id}`,
      person: entry.person,
    });
  }

  return docs;
}

export interface OfflineSearchIndex {
  search: (query: string) => OfflineSearchDocument[];
}

export function createOfflineSearchIndex(
  documents: readonly OfflineSearchDocument[],
): OfflineSearchIndex {
  const miniSearch = Reflect.construct(MiniSearch, [
    {
      fields: ["title", "subtitle", "body", "courseName"],
      storeFields: [
        "id",
        "kind",
        "title",
        "subtitle",
        "body",
        "courseId",
        "courseName",
        "courseIds",
        "courseNames",
        "href",
        "externalUrl",
        "person",
      ],
      processTerm: (term: string) => normalizeSearchText(term),
      searchOptions: {
        prefix: true,
        fuzzy: 0.28,
        combineWith: "AND",
        boost: { title: 3, courseName: 1.5 },
        processTerm: (term: string) => normalizeSearchText(term),
      },
    },
  ]) as MiniSearch<OfflineSearchDocument>;

  miniSearch.addAll([...documents]);

  return {
    search(rawQuery: string): OfflineSearchDocument[] {
      const trimmed = rawQuery.trim();
      if (!trimmed) {
        return [];
      }
      const results = miniSearch.search(trimmed);
      return results.map((result) => ({
        id: String(result.id),
        kind: result.kind as OfflineSearchKind,
        title: String(result.title),
        subtitle: String(result.subtitle),
        body: String(result.body ?? ""),
        courseId: Number(result.courseId),
        courseName: String(result.courseName),
        courseIds: Array.isArray(result.courseIds) ? (result.courseIds as number[]) : undefined,
        courseNames: Array.isArray(result.courseNames)
          ? (result.courseNames as string[])
          : undefined,
        href: String(result.href),
        externalUrl: result.externalUrl ? String(result.externalUrl) : undefined,
        person: result.person as CanvasCourseUser | undefined,
      }));
    },
  };
}
