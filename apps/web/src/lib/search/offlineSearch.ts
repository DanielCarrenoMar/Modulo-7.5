import { classifyModuleItem, type CanvasCourseUser } from "@modulo7/shared";
import MiniSearch from "minisearch";
import { getNavigatorOnline } from "../pwa/connectivity.ts";
import {
  getStoredAssignmentsForCourses,
  getStoredFavoriteCourses,
  getStoredFilesForCourses,
  getStoredModulesForCourses,
  getStoredPagesForCourses,
  getStoredPeopleForCourses,
} from "../storage/db.ts";
import { getStoredOfflineSyncEnabled } from "../storage/preferences.ts";
import { syncFavoriteCoursesOffline } from "../sync/offlineSync.ts";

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

export async function loadOfflineSearchDocuments(token: string): Promise<OfflineSearchDocument[]> {
  let favoriteCourses = await getStoredFavoriteCourses();

  if (getNavigatorOnline() && token && getStoredOfflineSyncEnabled()) {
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

  const [files, assignments, modules, pages, people] = await Promise.all([
    getStoredFilesForCourses(courseIds),
    getStoredAssignmentsForCourses(courseIds),
    getStoredModulesForCourses(courseIds),
    getStoredPagesForCourses(courseIds),
    getStoredPeopleForCourses(courseIds),
  ]);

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

  for (const person of people) {
    const courseName = courseNameById[person.courseId] ?? `Curso ${person.courseId}`;
    docs.push({
      id: `person:${person.courseId}:${person.id}`,
      kind: "person",
      title: person.name,
      subtitle: courseName,
      body: `${person.short_name ?? ""} ${person.email ?? ""}`.trim(),
      courseId: person.courseId,
      courseName,
      href: `/courses/${person.courseId}/people`,
      person: {
        id: person.id,
        name: person.name,
        short_name: person.short_name,
        sortable_name: person.sortable_name,
        avatar_url: person.avatar_url,
        email: person.email,
        enrollments: person.enrollments,
      },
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
        href: String(result.href),
        externalUrl: result.externalUrl ? String(result.externalUrl) : undefined,
        person: result.person as CanvasCourseUser | undefined,
      }));
    },
  };
}
