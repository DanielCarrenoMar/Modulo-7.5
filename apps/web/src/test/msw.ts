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

function encodeAscii(text: string): Uint8Array {
  return Uint8Array.from([...text].map((char) => char.charCodeAt(0) & 0xff));
}

export function createMinimalPdfBytes(): Uint8Array {
  const pdf = [
    "%PDF-1.4",
    "1 0 obj",
    "<< /Type /Catalog /Pages 2 0 R >>",
    "endobj",
    "2 0 obj",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "endobj",
    "3 0 obj",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>",
    "endobj",
    "xref",
    "0 4",
    "0000000000 65535 f ",
    "0000000009 00000 n ",
    "0000000058 00000 n ",
    "0000000115 00000 n ",
    "trailer",
    "<< /Size 4 /Root 1 0 R >>",
    "startxref",
    "190",
    "%%EOF",
    "",
  ].join("\n");
  return encodeAscii(pdf);
}

export function createMinimalPngBytes(): Uint8Array {
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82,
  ]);
}

function findFixtureFileById(fileId: number) {
  return Object.values(fixtureFilesByCourse)
    .flat()
    .find((file) => file.id === fileId);
}

function findFixtureFileByDownloadUrl(targetUrl: string) {
  return Object.values(fixtureFilesByCourse)
    .flat()
    .find((file) => file.url === targetUrl || targetUrl.includes(`/files/${file.id}`));
}

export const defaultCanvasHandlers = [
  http.get("*/canvas/api/v1/users/self/profile", () => HttpResponse.json(fixtureProfile)),
  http.get("*/canvas/api/v1/users/self/colors", () => HttpResponse.json(fixtureUserColors)),
  http.get("*/canvas/api/v1/users/self/dashboard_positions", () =>
    HttpResponse.json({ dashboard_positions: {} }),
  ),
  http.put("*/canvas/api/v1/users/self/dashboard_positions", async ({ request }) => {
    const body = (await request.json().catch(() => ({}))) as {
      dashboard_positions?: Record<string, number>;
    };
    return HttpResponse.json({ dashboard_positions: body.dashboard_positions ?? {} });
  }),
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
  http.get("*/canvas/api/v1/courses/:courseId/files/:fileId", ({ params }) => {
    const courseId = Number(params.courseId);
    const fileId = Number(params.fileId);
    const file = (fixtureFilesByCourse[courseId] ?? []).find((item) => item.id === fileId);
    if (!file) {
      return HttpResponse.json({ errors: [{ message: "Not found" }] }, { status: 404 });
    }
    return HttpResponse.json(file);
  }),
  http.get("*/canvas/api/v1/files/:fileId", ({ params }) => {
    const fileId = Number(params.fileId);
    const file = findFixtureFileById(fileId);
    if (!file) {
      return HttpResponse.json({ errors: [{ message: "Not found" }] }, { status: 404 });
    }
    return HttpResponse.json(file);
  }),
  http.get("*/canvas/download", ({ request }) => {
    const parsedUrl = URL.parse(request.url);
    const targetUrl = parsedUrl?.searchParams.get("url") ?? "";
    const file = findFixtureFileByDownloadUrl(targetUrl);
    const isImageTarget =
      !file && /\.(?:png|jpe?g|gif|webp|avif)(?:$|\?)|\/images\/|avatar/i.test(targetUrl);
    const contentType =
      file?.["content-type"] ??
      (isImageTarget
        ? /\.jpe?g(?:$|\?)/i.test(targetUrl)
          ? "image/jpeg"
          : "image/png"
        : "application/pdf");
    const bytes = contentType.startsWith("image/")
      ? createMinimalPngBytes()
      : contentType === "application/pdf"
        ? createMinimalPdfBytes()
        : encodeAscii(`mock-binary:${file?.filename ?? "file.bin"}`);
    return HttpResponse.arrayBuffer(bytes.slice().buffer, {
      headers: {
        "Content-Type": contentType,
      },
    });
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
  http.get("*/push/preferences", () =>
    HttpResponse.json({
      ok: true,
      enabled: false,
      subscribed: false,
      feedToken: null,
      preferences: {
        gradeNotificationsEnabled: false,
        assignmentNotificationsEnabled: false,
        fileNotificationsEnabled: false,
        remindersEnabled: false,
        reminderWindowsHours: [168, 72, 24],
        calendarFeedEnabled: false,
      },
    }),
  ),
  http.get("*/server-sync", () =>
    HttpResponse.json({
      ok: true,
      enabled: false,
      updatedAt: null,
      lastSeenAt: null,
      lastSeenActivityAt: null,
      subscribed: false,
      feedToken: null,
      preferences: {
        gradeNotificationsEnabled: false,
        assignmentNotificationsEnabled: false,
        fileNotificationsEnabled: false,
        remindersEnabled: false,
        reminderWindowsHours: [168, 72, 24],
        calendarFeedEnabled: false,
      },
      stats: {
        deletedEventUidsCount: 0,
        customEventsCount: 0,
        gradeStatesCount: 0,
        sentRemindersCount: 0,
      },
    }),
  ),
  http.put("*/activity/last-seen", async ({ request }) => {
    const body = (await request.json().catch(() => ({}))) as { lastSeenActivityAt?: string };
    return HttpResponse.json({
      ok: true,
      lastSeenActivityAt: body.lastSeenActivityAt ?? new Date().toISOString(),
    });
  }),
  http.delete("*/server-sync", () => HttpResponse.json({ ok: true, deleted: true })),
  http.get("*/calendar/events", () =>
    HttpResponse.json({
      ok: true,
      synced: false,
      deletedEventUids: [],
      customEvents: [],
      lastSeenActivityAt: null,
    }),
  ),
  http.get("*/global-state", () =>
    HttpResponse.json({
      ok: true,
      synced: false,
      state: { expandedModules: {}, recentFiles: [] },
    }),
  ),
  http.get("*/schedule", () =>
    HttpResponse.json({
      synced: false,
      schedule: null,
    }),
  ),
  http.put("*/schedule", () =>
    HttpResponse.json({
      synced: false,
      schedule: null,
    }),
  ),
  http.delete("*/schedule", () =>
    HttpResponse.json({
      synced: false,
      schedule: null,
    }),
  ),
  http.put("*/global-state", async ({ request }) => {
    const body = (await request.json().catch(() => ({}))) as {
      state?: { expandedModules?: Record<string, number[]>; recentFiles?: unknown[] };
    };
    return HttpResponse.json({
      ok: true,
      synced: true,
      state: body.state ?? { expandedModules: {}, recentFiles: [] },
    });
  }),
  http.get("*/app-updates", () => HttpResponse.json({ updates: [] })),
  http.get("*/canvas/api/v1/conversations", () => HttpResponse.json([])),
  http.get("*/canvas/api/v1/search/recipients", () => HttpResponse.json([])),
  http.get("https://www.googleapis.com/drive/v3/files", () => HttpResponse.json({ files: [] })),
  http.post("https://www.googleapis.com/drive/v3/files", () =>
    HttpResponse.json({ id: "drive-folder-default", name: "default" }),
  ),
  http.post("https://www.googleapis.com/upload/drive/v3/files", () =>
    HttpResponse.json({ id: "drive-file-default" }),
  ),
];

export const mswServer = setupServer(...defaultCanvasHandlers);
