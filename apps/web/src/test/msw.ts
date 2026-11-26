import {
  fixtureAnnouncementsByCourse,
  fixtureAssignmentsByCourse,
  fixtureConferencesByCourse,
  fixtureCourses,
  fixtureFilesByCourse,
  fixtureFrontPagesByCourse,
  fixtureModulesByCourse,
  fixturePagesByCourse,
  fixturePeopleByCourse,
  fixtureProfile,
  fixtureTabsByCourse,
  fixtureUserColors,
} from "@modulo7/shared/fixtures";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

export const defaultCanvasHandlers = [
  http.get("*/canvas/api/v1/users/self/profile", () => HttpResponse.json(fixtureProfile)),
  http.get("*/canvas/api/v1/users/self/colors", () => HttpResponse.json(fixtureUserColors)),
  http.get("*/canvas/api/v1/users/self/favorites/courses", () =>
    HttpResponse.json(fixtureCourses.filter((course) => course.is_favorite)),
  ),
  http.post("*/canvas/api/v1/users/self/favorites/courses/:courseId", ({ params }) => {
    const courseId = Number(params.courseId);
    const course = fixtureCourses.find((item) => item.id === courseId);
    if (!course) {
      return HttpResponse.json({ id: courseId, is_favorite: true });
    }
    return HttpResponse.json({ ...course, is_favorite: true });
  }),
  http.delete("*/canvas/api/v1/users/self/favorites/courses/:courseId", ({ params }) => {
    const courseId = Number(params.courseId);
    const course = fixtureCourses.find((item) => item.id === courseId);
    if (!course) {
      return HttpResponse.json({ id: courseId, is_favorite: false });
    }
    return HttpResponse.json({ ...course, is_favorite: false });
  }),
  http.get("*/canvas/api/v1/courses", () => HttpResponse.json(fixtureCourses)),
  http.get("*/canvas/api/v1/courses/:courseId", ({ params }) => {
    const courseId = Number(params.courseId);
    const course = fixtureCourses.find((item) => item.id === courseId);
    if (!course) {
      return HttpResponse.json({ errors: [{ message: "Not found" }] }, { status: 404 });
    }
    return HttpResponse.json(course);
  }),
  http.get("*/canvas/api/v1/courses/:courseId/front_page", ({ params }) => {
    const courseId = Number(params.courseId);
    const frontPage = fixtureFrontPagesByCourse[courseId];
    if (!frontPage) {
      return HttpResponse.json({ errors: [{ message: "Not found" }] }, { status: 404 });
    }
    return HttpResponse.json(frontPage);
  }),
  http.get("*/canvas/api/v1/courses/:courseId/tabs", ({ params }) => {
    const courseId = Number(params.courseId);
    return HttpResponse.json(fixtureTabsByCourse[courseId] ?? []);
  }),
  http.get("*/canvas/api/v1/courses/:courseId/users", ({ params }) => {
    const courseId = Number(params.courseId);
    return HttpResponse.json(fixturePeopleByCourse[courseId] ?? []);
  }),
  http.get("*/canvas/api/v1/courses/:courseId/conferences", ({ params }) => {
    const courseId = Number(params.courseId);
    return HttpResponse.json({ conferences: fixtureConferencesByCourse[courseId] ?? [] });
  }),
  http.get("*/canvas/api/v1/courses/:courseId/modules", ({ params }) => {
    const courseId = Number(params.courseId);
    return HttpResponse.json(fixtureModulesByCourse[courseId] ?? []);
  }),
  http.get("*/canvas/api/v1/courses/:courseId/files", ({ params }) => {
    const courseId = Number(params.courseId);
    return HttpResponse.json(fixtureFilesByCourse[courseId] ?? []);
  }),
  http.get("*/canvas/api/v1/courses/:courseId/assignments", ({ params }) => {
    const courseId = Number(params.courseId);
    return HttpResponse.json(fixtureAssignmentsByCourse[courseId] ?? []);
  }),
  http.get("*/canvas/api/v1/courses/:courseId/pages/:pageUrl", ({ params }) => {
    const courseId = Number(params.courseId);
    const pageUrl = String(params.pageUrl);
    const page = fixturePagesByCourse[courseId]?.[pageUrl];
    if (!page) {
      return HttpResponse.json({ errors: [{ message: "Not found" }] }, { status: 404 });
    }
    return HttpResponse.json(page);
  }),
  http.get("*/canvas/api/v1/announcements", ({ request }) => {
    const url = URL.parse(request.url);
    const codes = url?.searchParams.getAll("context_codes[]") ?? [];
    const announcements = codes.flatMap((code) => {
      const courseId = Number(code.replace("course_", ""));
      return fixtureAnnouncementsByCourse[courseId] ?? [];
    });
    return HttpResponse.json(announcements);
  }),
];

export const mswServer = setupServer(...defaultCanvasHandlers);
