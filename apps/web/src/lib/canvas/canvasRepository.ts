import {
  parseCanvasLinkHeader,
  type CanvasAnnouncement,
  type CanvasAssignment,
  type CanvasConference,
  type CanvasConferencesResponse,
  type CanvasCourse,
  type CanvasCourseTab,
  type CanvasCourseUser,
  type CanvasCreateSubmissionPayload,
  type CanvasDashboardPositionsResponse,
  type CanvasFile,
  type CanvasFileUploadPreRegisterResponse,
  type CanvasModule,
  type CanvasPage,
  type CanvasSubmission,
  type CanvasUploadedFileConfirmation,
  type CanvasUserColorsResponse,
  type CanvasUserProfile,
} from "@modulo7/shared";
import { getStoredPat, setPatExpired } from "../auth/canvasSession.ts";
import { createCanvasApiError, isCanvasApiError } from "./errors.ts";
import { scheduleCanvasRequest, type CanvasRequestPriority } from "./requestScheduler.ts";

export interface CanvasRepositoryOptions {
  priority?: CanvasRequestPriority;
}

export interface DownloadFileProgress {
  loadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
}

export interface DownloadFileOptions {
  expectedSizeBytes?: number;
  onProgress?: (progress: DownloadFileProgress) => void;
}

const MAX_PAGINATION_PAGES = 20;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const FILE_TRANSFER_TIMEOUT_MS = 60_000;
const DIRECT_DOWNLOAD_CONTENT_TYPE = "application/vnd.modulo7.direct-download+json";

function getWorkerBaseUrl(): string {
  const configured = import.meta.env.VITE_WORKER_BASE_URL;
  if (typeof configured === "string" && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }
  return "";
}

function buildProxyUrl(apiPath: string): string {
  const baseUrl = getWorkerBaseUrl();
  if (apiPath.startsWith("/canvas/")) {
    return `${baseUrl}${apiPath}`;
  }
  const normalizedPath = apiPath.startsWith("/") ? apiPath : `/${apiPath}`;
  return `${baseUrl}/canvas/api/v1${normalizedPath}`;
}

function buildDownloadProxyUrl(targetUrl: string): string {
  const baseUrl = getWorkerBaseUrl();
  return `${baseUrl}/canvas/download?url=${encodeURIComponent(targetUrl)}`;
}

function toNextProxyUrl(nextLinkUrl: string): string | null {
  const parsed = URL.parse(nextLinkUrl);
  if (!parsed) {
    return null;
  }
  if (parsed.pathname.startsWith("/canvas/api/v1/")) {
    return buildProxyUrl(`${parsed.pathname}${parsed.search}`);
  }
  if (parsed.pathname.startsWith("/api/v1/")) {
    return buildProxyUrl(`/canvas${parsed.pathname}${parsed.search}`);
  }
  return null;
}

export function createCanvasRepository(token: string, repositoryOptions?: CanvasRepositoryOptions) {
  const authHeader = `Bearer ${token}`;
  const priority: CanvasRequestPriority = repositoryOptions?.priority ?? "high";

  async function fetchRaw(
    url: string,
    init?: RequestInit,
    timeoutMs: number = DEFAULT_REQUEST_TIMEOUT_MS,
  ): Promise<Response> {
    const parentSignal = init?.signal ?? undefined;

    try {
      const response = await scheduleCanvasRequest({
        method: init?.method ?? "GET",
        url,
        token,
        priority,
        signal: parentSignal,
        execute: async () => {
          const attemptController = new AbortController();
          const timeoutId = setTimeout(() => attemptController.abort(), timeoutMs);
          const onOffline = () => attemptController.abort();
          const onParentAbort = () => attemptController.abort();

          if (typeof window !== "undefined") {
            window.addEventListener("offline", onOffline, { once: true });
          }
          if (parentSignal) {
            if (parentSignal.aborted) {
              attemptController.abort();
            } else {
              parentSignal.addEventListener("abort", onParentAbort, { once: true });
            }
          }

          try {
            return await fetch(url, {
              ...init,
              signal: attemptController.signal,
              headers: {
                Accept: "application/json",
                Authorization: authHeader,
                ...(init?.headers ?? {}),
              },
            });
          } finally {
            clearTimeout(timeoutId);
            if (typeof window !== "undefined") {
              window.removeEventListener("offline", onOffline);
            }
            parentSignal?.removeEventListener("abort", onParentAbort);
          }
        },
      });

      if (!response.ok) {
        if (response.status === 401) {
          const storedPat = getStoredPat();
          if (storedPat && token === storedPat) {
            setPatExpired(true);
          }
        }
        throw createCanvasApiError(response.status, `Error de Canvas (${response.status})`);
      }

      return response;
    } catch (error) {
      if (error && typeof error === "object" && "kind" in error && "status" in error) {
        throw error;
      }
      throw createCanvasApiError(0, "No se pudo conectar con Módulo 7.");
    }
  }

  async function requestJson<T>(apiPath: string, init?: RequestInit): Promise<T> {
    const response = await fetchRaw(buildProxyUrl(apiPath), init);
    return (await response.json()) as T;
  }

  async function requestPaginated<T>(apiPath: string): Promise<T[]> {
    const results: T[] = [];
    let nextUrl: string | null = buildProxyUrl(apiPath);
    let pageCount = 0;

    while (nextUrl && pageCount < MAX_PAGINATION_PAGES) {
      const response = await fetchRaw(nextUrl);
      const pageItems = (await response.json()) as T[];
      results.push(...pageItems);

      const links = parseCanvasLinkHeader(response.headers.get("Link"));
      nextUrl = links.next ? toNextProxyUrl(links.next) : null;
      pageCount += 1;
    }

    return results;
  }

  return {
    getProfile(): Promise<CanvasUserProfile> {
      return requestJson<CanvasUserProfile>("/users/self/profile");
    },
    getUserColors(): Promise<CanvasUserColorsResponse> {
      return requestJson<CanvasUserColorsResponse>("/users/self/colors");
    },
    updateCourseColor(courseId: number, hexcode: string): Promise<{ hexcode: string }> {
      return requestJson<{ hexcode: string }>(`/users/self/colors/course_${courseId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ hexcode }),
      });
    },
    getDashboardPositions(): Promise<CanvasDashboardPositionsResponse> {
      return requestJson<CanvasDashboardPositionsResponse>("/users/self/dashboard_positions");
    },
    updateDashboardPositions(
      dashboardPositions: Record<string, number>,
    ): Promise<CanvasDashboardPositionsResponse> {
      return requestJson<CanvasDashboardPositionsResponse>("/users/self/dashboard_positions", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ dashboard_positions: dashboardPositions }),
      });
    },
    getFavoriteCourses(): Promise<CanvasCourse[]> {
      return requestPaginated<CanvasCourse>(
        "/users/self/favorites/courses?per_page=100&include[]=course_image&include[]=term",
      );
    },
    getAllCourses(): Promise<CanvasCourse[]> {
      return requestPaginated<CanvasCourse>(
        "/courses?per_page=100&enrollment_state=active&include[]=term&include[]=favorites&include[]=course_image",
      );
    },
    getAllCoursesForWrapped(): Promise<CanvasCourse[]> {
      return requestPaginated<CanvasCourse>(
        "/courses?per_page=100&state[]=available&state[]=completed&include[]=term&include[]=favorites&include[]=course_image",
      );
    },
    addFavoriteCourse(courseId: number): Promise<CanvasCourse> {
      return requestJson<CanvasCourse>(`/users/self/favorites/courses/${courseId}`, {
        method: "POST",
      });
    },
    removeFavoriteCourse(courseId: number): Promise<CanvasCourse> {
      return requestJson<CanvasCourse>(`/users/self/favorites/courses/${courseId}`, {
        method: "DELETE",
      });
    },
    getCourse(courseId: number): Promise<CanvasCourse> {
      return requestJson<CanvasCourse>(
        `/courses/${courseId}?include[]=syllabus_body&include[]=term&include[]=course_image`,
      );
    },
    async getCourseFrontPage(courseId: number): Promise<CanvasPage | null> {
      try {
        return await requestJson<CanvasPage>(`/courses/${courseId}/front_page`);
      } catch (error) {
        if (isCanvasApiError(error) && error.status === 404) {
          return null;
        }
        throw error;
      }
    },
    getCourseModules(courseId: number): Promise<CanvasModule[]> {
      return requestPaginated<CanvasModule>(
        `/courses/${courseId}/modules?per_page=100&include[]=items`,
      );
    },
    getCourseFiles(courseId: number): Promise<CanvasFile[]> {
      return requestPaginated<CanvasFile>(`/courses/${courseId}/files?per_page=100`);
    },
    getCourseFile(courseId: number, fileId: number): Promise<CanvasFile> {
      return requestJson<CanvasFile>(`/courses/${courseId}/files/${fileId}`);
    },
    getFile(fileId: number): Promise<CanvasFile> {
      return requestJson<CanvasFile>(`/files/${fileId}`);
    },
    getCoursePage(courseId: number, pageUrl: string): Promise<CanvasPage> {
      return requestJson<CanvasPage>(`/courses/${courseId}/pages/${encodeURIComponent(pageUrl)}`);
    },
    getCourseAssignments(courseId: number): Promise<CanvasAssignment[]> {
      return requestPaginated<CanvasAssignment>(
        `/courses/${courseId}/assignments?per_page=100&include[]=submission&include[]=score_statistics`,
      );
    },
    getCourseAnnouncements(courseId: number): Promise<CanvasAnnouncement[]> {
      return requestPaginated<CanvasAnnouncement>(
        `/announcements?per_page=100&context_codes[]=course_${courseId}`,
      );
    },
    getAnnouncementsForCourses(
      courseIds: readonly number[],
      options?: { startDate?: string; endDate?: string },
    ): Promise<CanvasAnnouncement[]> {
      if (courseIds.length === 0) {
        return Promise.resolve([]);
      }
      const params = new URLSearchParams();
      params.set("per_page", "100");
      if (options?.startDate) {
        params.set("start_date", options.startDate);
      }
      if (options?.endDate) {
        params.set("end_date", options.endDate);
      }
      for (const courseId of courseIds) {
        params.append("context_codes[]", `course_${courseId}`);
      }
      return requestPaginated<CanvasAnnouncement>(`/announcements?${params.toString()}`);
    },
    getCourseTabs(courseId: number): Promise<CanvasCourseTab[]> {
      return requestPaginated<CanvasCourseTab>(`/courses/${courseId}/tabs?per_page=100`);
    },
    getCoursePeople(courseId: number): Promise<CanvasCourseUser[]> {
      return requestPaginated<CanvasCourseUser>(
        `/courses/${courseId}/users?per_page=100&include[]=enrollments&include[]=avatar_url&include[]=bio`,
      );
    },
    async getCourseConferences(courseId: number): Promise<CanvasConference[]> {
      const data = await requestJson<CanvasConferencesResponse | CanvasConference[]>(
        `/courses/${courseId}/conferences`,
      );
      return Array.isArray(data) ? data : (data.conferences ?? []);
    },
    async downloadFile(
      targetUrl: string,
      options?: DownloadFileOptions,
    ): Promise<{ blob: Blob; contentType: string }> {
      let response = await fetchRaw(
        buildDownloadProxyUrl(targetUrl),
        {
          headers: {
            Accept: "*/*",
          },
        },
        FILE_TRANSFER_TIMEOUT_MS,
      );

      const initialContentType = response.headers.get("Content-Type")?.toLowerCase() ?? "";
      if (initialContentType.includes(DIRECT_DOWNLOAD_CONTENT_TYPE)) {
        const payload = (await response.json()) as { directUrl?: unknown };
        if (typeof payload.directUrl !== "string" || !payload.directUrl.startsWith("https://")) {
          throw createCanvasApiError(502, "Error de Canvas (502)");
        }

        const directController = new AbortController();
        const directTimeoutId = setTimeout(
          () => directController.abort(),
          FILE_TRANSFER_TIMEOUT_MS,
        );
        const onDirectOffline = () => directController.abort();
        if (typeof window !== "undefined") {
          window.addEventListener("offline", onDirectOffline, { once: true });
        }

        try {
          const directResponse = await fetch(payload.directUrl, {
            method: "GET",
            signal: directController.signal,
          });
          if (!directResponse.ok) {
            throw createCanvasApiError(
              directResponse.status,
              `Error de Canvas (${directResponse.status})`,
            );
          }
          response = directResponse;
        } catch (error) {
          if (error && typeof error === "object" && "kind" in error && "status" in error) {
            throw error;
          }
          throw createCanvasApiError(0, "No se pudo conectar con Módulo 7.");
        } finally {
          clearTimeout(directTimeoutId);
          if (typeof window !== "undefined") {
            window.removeEventListener("offline", onDirectOffline);
          }
        }
      }

      const contentType = response.headers.get("Content-Type") ?? "application/octet-stream";
      const headerLength = Number(response.headers.get("Content-Length"));
      const totalBytes =
        Number.isFinite(headerLength) && headerLength > 0
          ? headerLength
          : options?.expectedSizeBytes && options.expectedSizeBytes > 0
            ? options.expectedSizeBytes
            : null;

      if (response.body && typeof response.body.getReader === "function") {
        const reader = response.body.getReader();
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        let loadedBytes = 0;

        options?.onProgress?.({
          loadedBytes: 0,
          totalBytes,
          percent: totalBytes ? 0 : null,
        });

        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          if (value && value.byteLength > 0) {
            const copy = new Uint8Array(value.byteLength);
            copy.set(value);
            chunks.push(copy);
            loadedBytes += value.byteLength;
            const percent = totalBytes
              ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100))
              : null;
            options?.onProgress?.({ loadedBytes, totalBytes, percent });
          }
        }

        const blob = Reflect.construct(Blob, [chunks, { type: contentType }]) as Blob;
        return { blob, contentType };
      }

      options?.onProgress?.({
        loadedBytes: 0,
        totalBytes,
        percent: totalBytes ? 0 : null,
      });
      const buffer = await response.arrayBuffer();
      const loadedBytes = buffer.byteLength;
      const resolvedTotal = totalBytes ?? (loadedBytes > 0 ? loadedBytes : null);
      options?.onProgress?.({
        loadedBytes,
        totalBytes: resolvedTotal,
        percent: resolvedTotal ? 100 : null,
      });
      const blob = Reflect.construct(Blob, [[buffer], { type: contentType }]) as Blob;
      return { blob, contentType };
    },
    preRegisterConversationFileUpload(file: {
      name: string;
      size: number;
      contentType: string;
    }): Promise<CanvasFileUploadPreRegisterResponse> {
      return requestJson<CanvasFileUploadPreRegisterResponse>("/users/self/files", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: file.name,
          size: file.size,
          content_type: file.contentType || "application/octet-stream",
          parent_folder_path: "conversation attachments",
          on_duplicate: "rename",
        }),
      });
    },
    preRegisterAssignmentFileUpload(
      courseId: number,
      assignmentId: number,
      file: { name: string; size: number; contentType: string },
    ): Promise<CanvasFileUploadPreRegisterResponse> {
      return requestJson<CanvasFileUploadPreRegisterResponse>(
        `/courses/${courseId}/assignments/${assignmentId}/submissions/self/files`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: file.name,
            size: file.size,
            content_type: file.contentType || "application/octet-stream",
          }),
        },
      );
    },
    async uploadFileToStorage(
      uploadUrl: string,
      uploadParams: Record<string, string>,
      file: File,
      fileParam = "file",
    ): Promise<CanvasUploadedFileConfirmation> {
      const formData = new FormData();
      formData.append("upload_url", uploadUrl);
      formData.append("upload_params", JSON.stringify(uploadParams));
      formData.append("file_param", fileParam);
      formData.append("file", file);

      const response = await fetchRaw(
        buildProxyUrl("/canvas/upload"),
        {
          method: "POST",
          body: formData,
        },
        FILE_TRANSFER_TIMEOUT_MS,
      );
      return (await response.json()) as CanvasUploadedFileConfirmation;
    },
    submitAssignmentFiles(
      courseId: number,
      assignmentId: number,
      fileIds: number[],
    ): Promise<CanvasSubmission> {
      const payload: CanvasCreateSubmissionPayload = {
        submission: {
          submission_type: "online_upload",
          file_ids: fileIds,
        },
      };
      return requestJson<CanvasSubmission>(
        `/courses/${courseId}/assignments/${assignmentId}/submissions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
      );
    },
    async listConversations(): Promise<CanvasConversation[]> {
      const [inbox, sent] = await Promise.all([
        requestJson<CanvasConversation[]>("/conversations?per_page=50"),
        requestJson<CanvasConversation[]>("/conversations?scope=sent&per_page=50"),
      ]);
      const byId = new Map<number, CanvasConversation>();
      for (const rawConv of [...inbox, ...sent]) {
        const conv = normalizeConversationLatestMessage(rawConv);
        const existing = byId.get(conv.id);
        if (!existing) {
          byId.set(conv.id, conv);
          continue;
        }
        const existingTime = Date.parse(existing.last_message_at ?? "");
        const nextTime = Date.parse(conv.last_message_at ?? "");
        const newer =
          Number.isFinite(nextTime) && (!Number.isFinite(existingTime) || nextTime > existingTime)
            ? conv
            : existing;
        byId.set(conv.id, {
          ...newer,
          workflow_state:
            existing.workflow_state === "unread" || conv.workflow_state === "unread"
              ? "unread"
              : newer.workflow_state,
        });
      }
      return Array.from(byId.values()).sort((a, b) => {
        const timeA = Date.parse(a.last_message_at ?? "");
        const timeB = Date.parse(b.last_message_at ?? "");
        return (Number.isFinite(timeB) ? timeB : 0) - (Number.isFinite(timeA) ? timeA : 0);
      });
    },
    getConversation(conversationId: number): Promise<CanvasConversation> {
      return requestJson<CanvasConversation>(`/conversations/${conversationId}`);
    },
    markConversationRead(conversationId: number): Promise<CanvasConversation> {
      return requestJson<CanvasConversation>(`/conversations/${conversationId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ conversation: { workflow_state: "read" } }),
      });
    },
    addConversationMessage(
      conversationId: number,
      body: string,
      attachmentIds?: number[],
    ): Promise<CanvasConversation> {
      return requestJson<CanvasConversation>(`/conversations/${conversationId}/add_message`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          body,
          ...(attachmentIds && attachmentIds.length > 0 ? { attachment_ids: attachmentIds } : {}),
        }),
      });
    },
    createConversation(
      recipients: string[],
      body: string,
      subject?: string,
      attachmentIds?: number[],
    ): Promise<CanvasConversation[]> {
      return requestJson<CanvasConversation[]>("/conversations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          recipients,
          body,
          ...(subject ? { subject } : {}),
          ...(attachmentIds && attachmentIds.length > 0 ? { attachment_ids: attachmentIds } : {}),
        }),
      });
    },
    searchRecipients(search?: string): Promise<CanvasRecipient[]> {
      const query = search?.trim()
        ? `?per_page=30&search=${encodeURIComponent(search.trim())}`
        : "?per_page=30";
      return requestJson<CanvasRecipient[]>(`/search/recipients${query}`);
    },
  };
}

export interface CanvasConversationParticipant {
  id: number;
  name: string;
  full_name?: string;
  avatar_url?: string | null;
  registered_in_app?: boolean;
}

export interface CanvasConversationAttachment {
  id: number;
  display_name?: string;
  filename?: string;
  url: string;
  size?: number;
  "content-type"?: string;
}

export interface CanvasConversationMessage {
  id: number;
  created_at: string;
  body: string;
  author_id: number;
  attachments?: CanvasConversationAttachment[];
}

export interface CanvasConversation {
  id: number;
  subject?: string;
  workflow_state: "read" | "unread" | "archived" | string;
  last_message?: string | null;
  last_message_at?: string | null;
  last_authored_message?: string | null;
  last_authored_message_at?: string | null;
  message_count?: number;
  participants?: CanvasConversationParticipant[];
  messages?: CanvasConversationMessage[];
}

function normalizeConversationLatestMessage(conv: CanvasConversation): CanvasConversation {
  const receivedAt = Date.parse(conv.last_message_at ?? "");
  const authoredAt = Date.parse(conv.last_authored_message_at ?? "");
  const hasAuthoredText = Boolean(conv.last_authored_message);
  const useAuthored =
    (Number.isFinite(authoredAt) && (!Number.isFinite(receivedAt) || authoredAt > receivedAt)) ||
    (!conv.last_message && hasAuthoredText);

  if (!useAuthored) {
    return conv;
  }

  return {
    ...conv,
    last_message: conv.last_authored_message ?? conv.last_message,
    last_message_at: conv.last_authored_message_at ?? conv.last_message_at,
  };
}

export interface CanvasRecipient {
  id: string | number;
  name: string;
  full_name?: string;
  avatar_url?: string | null;
  type?: string;
  registered_in_app?: boolean;
}
