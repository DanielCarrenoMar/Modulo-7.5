/**
 * Tipos de respuestas de la API REST v1 de Canvas LMS (modulo7.ucab.edu.ve).
 */

export interface CanvasUserProfile {
  id: number;
  name: string;
  short_name?: string;
  sortable_name?: string;
  avatar_url?: string | null;
  primary_email?: string;
  login_id?: string;
  registered_in_app?: boolean;
}

export interface CanvasTerm {
  id: number;
  name: string;
  start_at: string | null;
  end_at: string | null;
}

export interface CanvasCourse {
  id: number;
  name: string;
  course_code: string;
  workflow_state?: "unpublished" | "available" | "completed" | "deleted";
  enrollment_term_id?: number;
  term?: CanvasTerm;
  is_favorite?: boolean;
  image_download_url?: string | null;
  public_description?: string | null;
  syllabus_body?: string | null;
  start_at?: string | null;
  end_at?: string | null;
}

export interface CanvasUserColorsResponse {
  custom_colors: Record<string, string>;
}

export interface CanvasDashboardPositionsResponse {
  dashboard_positions: Record<string, number>;
}

export type CanvasModuleItemType =
  | "File"
  | "Page"
  | "Discussion"
  | "Assignment"
  | "Quiz"
  | "SubHeader"
  | "ExternalUrl"
  | "ExternalTool";

export interface CanvasModuleItem {
  id: number;
  module_id: number;
  position: number;
  title: string;
  indent?: number;
  type: CanvasModuleItemType;
  content_id?: number;
  html_url?: string;
  url?: string;
  page_url?: string;
  external_url?: string;
  published?: boolean;
}

export interface CanvasModule {
  id: number;
  name: string;
  position: number;
  unlock_at?: string | null;
  published?: boolean;
  items_count?: number;
  items?: CanvasModuleItem[];
}

export interface CanvasFile {
  id: number;
  folder_id?: number;
  display_name: string;
  filename: string;
  "content-type": string;
  url: string;
  size: number;
  created_at?: string;
  updated_at?: string;
  locked?: boolean;
  hidden?: boolean;
  locked_for_user?: boolean;
}

export interface CanvasPage {
  page_id?: number;
  url: string;
  title: string;
  body: string | null;
  created_at?: string;
  updated_at?: string;
  published?: boolean;
  html_url?: string;
}

export interface CanvasAnnouncement {
  id: number;
  title: string;
  message: string;
  posted_at: string | null;
  delayed_post_at?: string | null;
  context_code?: string;
  html_url?: string;
  author?: {
    id?: number;
    display_name?: string;
    avatar_image_url?: string | null;
  };
}

export interface CanvasScoreStatistics {
  min: number;
  max: number;
  mean: number;
  lower_q?: number;
  median?: number;
  upper_q?: number;
}

export interface CanvasSubmission {
  id: number;
  assignment_id: number;
  attempt?: number | null;
  score: number | null;
  grade: string | null;
  graded_at: string | null;
  submitted_at: string | null;
  workflow_state: "submitted" | "unsubmitted" | "graded" | "pending_review";
  late?: boolean;
  missing?: boolean;
  attachments?: CanvasFile[];
}

export interface CanvasAssignment {
  id: number;
  course_id: number;
  name: string;
  description: string | null;
  due_at: string | null;
  unlock_at?: string | null;
  lock_at?: string | null;
  points_possible: number | null;
  grading_type?: "pass_fail" | "percent" | "letter_grade" | "gpa_scale" | "points" | "not_graded";
  submission_types?: string[];
  allowed_extensions?: string[];
  allowed_attempts?: number;
  is_quiz_assignment?: boolean;
  quiz_id?: number;
  html_url: string;
  updated_at: string;
  published?: boolean;
  submission?: CanvasSubmission;
  score_statistics?: CanvasScoreStatistics;
}

export interface CanvasCourseTab {
  id: string;
  label: string;
  type?: "internal" | "external";
  html_url?: string;
  full_url?: string;
  position?: number;
  visibility?: "public" | "members" | "admins" | "none";
  hidden?: boolean;
}

export interface CanvasEnrollmentSummary {
  id?: number;
  type: string;
  role?: string;
  enrollment_state?: string;
}

export interface CanvasCourseUser {
  id: number;
  name: string;
  short_name?: string;
  sortable_name?: string;
  avatar_url?: string | null;
  bio?: string | null;
  email?: string;
  enrollments?: CanvasEnrollmentSummary[];
  registered_in_app?: boolean;
}

export interface CanvasConferenceRecording {
  recording_id?: string;
  title?: string;
  duration_minutes?: number;
  playback_url?: string;
  created_at?: number | string;
}

export interface CanvasConference {
  id: number;
  title: string;
  conference_type?: string;
  description?: string | null;
  duration?: number | null;
  started_at?: string | null;
  ended_at?: string | null;
  url?: string | null;
  join_url?: string | null;
  long_running?: boolean;
  recordings?: CanvasConferenceRecording[] | null;
}

export interface CanvasConferencesResponse {
  conferences: CanvasConference[];
}

export interface CanvasFileUploadPreRegisterResponse {
  upload_url: string;
  upload_params: Record<string, string>;
  file_param?: string;
}

export interface CanvasUploadedFileConfirmation {
  id: number;
  display_name?: string;
  filename?: string;
  size?: number;
  content_type?: string;
  url?: string;
}

export interface CanvasCreateSubmissionPayload {
  submission: {
    submission_type: "online_upload";
    file_ids: number[];
  };
}
