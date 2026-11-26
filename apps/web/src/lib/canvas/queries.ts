import type { CanvasAssignment, CanvasCourse } from "@modulo7/shared";
import { queryOptions } from "@tanstack/react-query";
import { createCanvasClient } from "./client.ts";

export interface FavoriteCoursesAssignmentsData {
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  courseNameById: Record<number, string>;
}

export const canvasQueryKeys = {
  profile: (token: string) => ["canvas", token, "profile"] as const,
  userColors: (token: string) => ["canvas", token, "colors"] as const,
  favoriteCourses: (token: string) => ["canvas", token, "favorites"] as const,
  allCourses: (token: string) => ["canvas", token, "courses"] as const,
  course: (token: string, courseId: number) => ["canvas", token, "course", courseId] as const,
  courseFrontPage: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "front-page"] as const,
  courseModules: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "modules"] as const,
  coursePage: (token: string, courseId: number, pageUrl: string) =>
    ["canvas", token, "course", courseId, "page", pageUrl] as const,
  courseAssignments: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "assignments"] as const,
  courseAnnouncements: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "announcements"] as const,
  courseTabs: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "tabs"] as const,
  coursePeople: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "people"] as const,
  courseConferences: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "conferences"] as const,
  favoriteAssignments: (token: string) => ["canvas", token, "favorite-assignments"] as const,
};

export function profileQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.profile(token),
    queryFn: () => createCanvasClient(token).getProfile(),
  });
}

export function userColorsQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.userColors(token),
    queryFn: () => createCanvasClient(token).getUserColors(),
  });
}

export function favoriteCoursesQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.favoriteCourses(token),
    queryFn: () => createCanvasClient(token).getFavoriteCourses(),
  });
}

export function allCoursesQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.allCourses(token),
    queryFn: () => createCanvasClient(token).getAllCourses(),
  });
}

export function courseDetailQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.course(token, courseId),
    queryFn: () => createCanvasClient(token).getCourse(courseId),
  });
}

export function courseFrontPageQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseFrontPage(token, courseId),
    queryFn: () => createCanvasClient(token).getCourseFrontPage(courseId),
  });
}

export function courseModulesQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseModules(token, courseId),
    queryFn: () => createCanvasClient(token).getCourseModules(courseId),
  });
}

export function coursePageQueryOptions(token: string, courseId: number, pageUrl: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.coursePage(token, courseId, pageUrl),
    queryFn: () => createCanvasClient(token).getCoursePage(courseId, pageUrl),
  });
}

export function courseAssignmentsQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseAssignments(token, courseId),
    queryFn: () => createCanvasClient(token).getCourseAssignments(courseId),
  });
}

export function courseAnnouncementsQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseAnnouncements(token, courseId),
    queryFn: () => createCanvasClient(token).getCourseAnnouncements(courseId),
  });
}

export function courseTabsQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseTabs(token, courseId),
    queryFn: () => createCanvasClient(token).getCourseTabs(courseId),
  });
}

export function coursePeopleQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.coursePeople(token, courseId),
    queryFn: () => createCanvasClient(token).getCoursePeople(courseId),
  });
}

export function courseConferencesQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseConferences(token, courseId),
    queryFn: () => createCanvasClient(token).getCourseConferences(courseId),
  });
}

export function favoriteAssignmentsQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.favoriteAssignments(token),
    queryFn: async (): Promise<FavoriteCoursesAssignmentsData> => {
      const client = createCanvasClient(token);
      const courses = await client.getFavoriteCourses();
      const assignmentsByCourse = await Promise.all(
        courses.map((course) => client.getCourseAssignments(course.id)),
      );
      const courseNameById = Object.fromEntries(courses.map((course) => [course.id, course.name]));
      return {
        courses,
        assignments: assignmentsByCourse.flat(),
        courseNameById,
      };
    },
  });
}
