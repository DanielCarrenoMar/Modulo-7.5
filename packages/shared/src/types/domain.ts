/**
 * Tipos de dominio propios de Módulo 7 (PWA).
 */

export const MODULO7_ORIGIN = "https://modulo7.ucab.edu.ve" as const;

export const MODULO7_SETTINGS_URL =
  `${MODULO7_ORIGIN}/profile/settings#register_service_mount_point` as const;

export const PAT_TUTORIAL_YOUTUBE_URL = "https://youtu.be/ujF56UDGsX8" as const;

export const SCHEDULE_TUTORIAL_YOUTUBE_URL = "https://youtu.be/AnqXff2TkCM" as const;

export const ALLOWED_DOWNLOAD_HOST_PATTERNS = [
  /^modulo7\.ucab\.edu\.ve$/i,
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.instructure\.com$/i,
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.canvas-user-content\.com$/i,
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.inscloudgate\.net$/i,
  /^instructure-uploads(?:-(?:2|iad|pdx|yul|eu|fra|apse1|apse2))?\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/i,
  /^images\.unsplash\.com$/i,
] as const;

export type ThemePreference = "system" | "light" | "dark";

export type CoursesViewMode = "blocks" | "tabs" | "list";

export type DefaultStartTab = "courses" | "schedule" | "calendar" | "chat";

export type ModuleItemAction =
  | { kind: "in_app_page"; pageUrl: string }
  | { kind: "in_app_file"; fileId: number }
  | { kind: "in_app_assignment"; assignmentId: number }
  | { kind: "subheader" }
  | { kind: "external_quiz"; url: string; label: string }
  | { kind: "external_discussion"; url: string; label: string }
  | { kind: "external_link"; url: string; label: string };

export interface Base20ScoreStatistics {
  min: number;
  max: number;
  mean: number;
  lowerQ?: number;
  median?: number;
  upperQ?: number;
}

export interface AssignmentFieldDiff {
  field: "due_at" | "points_possible" | "description";
  previousValue: string | number | null;
  currentValue: string | number | null;
}

export interface AssignmentDiffRecord {
  id: string;
  courseId: number;
  assignmentId: number;
  assignmentName: string;
  detectedAt: string;
  updatedAt: string;
  changes: AssignmentFieldDiff[];
}

export interface CalendarEventAttachmentSummary {
  total: number;
  pdfCount: number;
}

export interface CalendarDeadlineEvent {
  uid: string;
  courseId: number;
  courseName: string;
  title: string;
  dueAt: string;
  description?: string;
  url?: string;
  source: "canvas_assignment" | "custom_event";
  weightPercent?: number;
  color?: string;
  attachments?: CalendarEventAttachmentSummary;
  fileOrigin?: string | null;
}

export interface CustomCalendarEvent {
  id: string;
  courseId?: number;
  courseName?: string;
  title: string;
  date: string;
  weightPercent: number | null;
  description?: string;
  fileOrigin?: string | null;
  updatedAt?: string;
  deletedAt?: string | null;
}

export interface SharedCalendarEventPayload {
  title: string;
  dueAt: string;
  description?: string;
  weightPercent?: number | null;
  courseId?: number;
  courseName?: string;
}

export interface SharedCalendarMessagePayload {
  version: number;
  calendarName?: string;
  events: SharedCalendarEventPayload[];
}

export interface SerializeSharedCalendarMessageInput {
  version?: number;
  calendarName?: string;
  events: readonly SharedCalendarEventPayload[];
}

export interface PushPreferences {
  gradeNotificationsEnabled: boolean;
  assignmentNotificationsEnabled?: boolean;
  fileNotificationsEnabled?: boolean;
  remindersEnabled: boolean;
  reminderWindowsHours: number[];
  calendarFeedEnabled: boolean;
  messageNotificationsEnabled?: boolean;
}

export interface WebPushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export type AiProviderKind = "gemini" | "openrouter" | "openai" | "anthropic" | "openai_compatible";

export type AiReasoningEffort = "minimal" | "low" | "medium" | "high" | "xhigh";

export interface AiProviderConfig {
  provider: AiProviderKind;
  apiKey: string;
  model: string;
  baseUrl?: string;
  useWorkerProxy?: boolean;
  reasoningEffort?: AiReasoningEffort;
}

export interface ExtractedEvaluation {
  title: string;
  date: string;
  weightPercent: number | null;
  notes?: string;
  fileOrigin?: string | null;
}

export type EvaluationCandidateSource = "page" | "file" | "pdf";

export interface EvaluationCandidate {
  id: string;
  courseId: number;
  title: string;
  source: EvaluationCandidateSource;
  filename?: string;
  textContent?: string;
  downloaded?: boolean;
  priorityScore: number;
  detectedDates: string[];
  hasDateSignals: boolean;
}

export interface AiProxyRequestPayload {
  provider: AiProviderKind;
  targetUrl: string;
  headers?: Record<string, string>;
  body: unknown;
}

export type StructuredExtractionResult =
  | { ok: true; evaluations: ExtractedEvaluation[] }
  | { ok: false; error: string };

export interface AppUpdateRecord {
  id: number;
  title: string;
  contentMarkdown: string;
  publishedAt: string;
  createdAt: string;
}

export type ScheduleDayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface ScheduleBlock {
  id: string;
  nrc: string;
  courseName: string;
  professor: string | null;
  dayOfWeek: ScheduleDayOfWeek;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  room: string | null;
  credits?: number | null;
}

export interface ScheduleImportMeta {
  fileName: string;
  importedAt: string;
  totalBlocks: number;
  uniqueNrcs: number;
  pageCount: number;
  totalCredits?: number;
}

export interface CustomScheduleBlock {
  id: string;
  title: string;
  dayOfWeek: ScheduleDayOfWeek;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  room: string | null;
  secondaryText: string | null;
  color: string | null;
}

export type ScheduleCanvasTheme = "default" | "light" | "dark_solid" | "dark_themed";
export type ScheduleBlockStyle = "pastel" | "outline" | "dotted" | "solid";
export type ScheduleCornerStyle = "rounded" | "sharp";
export type ScheduleGridLineStyle = "solid" | "dashed" | "subtle";
export type ScheduleFontPreset = "sans" | "geometric" | "display_outline";
export type ScheduleDecorationPreset = "none" | "stars" | "sparkles" | "dots";

export interface ScheduleFieldVisibility {
  showRoom: boolean;
  showProfessor: boolean;
  showNrc: boolean;
  showCompactRoom: boolean;
}

export interface ScheduleCustomization {
  canvasTheme: ScheduleCanvasTheme;
  blockStyle: ScheduleBlockStyle;
  cornerStyle: ScheduleCornerStyle;
  gridLineStyle: ScheduleGridLineStyle;
  fontPreset: ScheduleFontPreset;
  decorationPreset: ScheduleDecorationPreset;
  fieldVisibility: ScheduleFieldVisibility;
}

export interface ScheduleSyncPayload {
  meta: ScheduleImportMeta | null;
  blocks: ScheduleBlock[];
  customBlocks?: CustomScheduleBlock[];
  customization?: ScheduleCustomization;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SchedulePdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height?: number;
}

export interface SchedulePdfPageInput {
  pageNumber: number;
  items: readonly SchedulePdfTextItem[];
}

export interface MatchedScheduleBlock extends ScheduleBlock {
  courseId: number;
  canvasCourseName: string;
  matchSource: "nrc" | "name";
}
