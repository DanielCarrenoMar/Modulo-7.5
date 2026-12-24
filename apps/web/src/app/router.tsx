import type { DefaultStartTab } from "@modulo7/shared";
import { Suspense, useEffect, useState } from "react";
import {
  createRoutesFromElements,
  Navigate,
  Outlet,
  Route,
  ScrollRestoration,
  useLocation,
  type RouteObject,
} from "react-router";
import { LandingPage } from "../features/marketing/LandingPage.tsx";
import { ActivityFeedPage } from "../features/activity/ActivityFeedPage.tsx";
import { OnboardingPage } from "../features/auth/OnboardingPage.tsx";
import { CalendarEventDetailPage } from "../features/calendar/CalendarEventDetailPage.tsx";
import { CalendarPage } from "../features/calendar/CalendarPage.tsx";
import { ChatPage } from "../features/chat/ChatPage.tsx";
import { AllCoursesPage } from "../features/courses/AllCoursesPage.tsx";
import { AssignmentDetailView } from "../features/courses/AssignmentDetailView.tsx";
import { CourseDetailPage } from "../features/courses/CourseDetailPage.tsx";
import { CoursePageView } from "../features/courses/CoursePageView.tsx";
import { CoursesDashboardPage } from "../features/courses/CoursesDashboardPage.tsx";
import { FileViewerPage } from "../features/files/FileViewerPage.tsx";
import { PrivacyPolicyPage } from "../features/legal/PrivacyPolicyPage.tsx";
import { TermsOfServicePage } from "../features/legal/TermsOfServicePage.tsx";
import { PersonDetailPage } from "../features/people/PersonDetailPage.tsx";
import { SchedulePage } from "../features/schedule/SchedulePage.tsx";
import { SearchPage } from "../features/search/SearchPage.tsx";
import { AboutSettingsPage } from "../features/settings/about/AboutSettingsPage.tsx";
import { AiSettingsPage } from "../features/settings/ai/AiSettingsPage.tsx";
import { AppearanceSettingsPage } from "../features/settings/appearance/AppearanceSettingsPage.tsx";
import { GoogleDriveSettingsPage } from "../features/settings/google-drive/GoogleDriveSettingsPage.tsx";
import { GraderSettingsPage } from "../features/settings/grader/GraderSettingsPage.tsx";
import { SettingsPage } from "../features/settings/SettingsPage.tsx";
import { McpSettingsPage } from "../features/settings/mcp/McpSettingsPage.tsx";
import { NotificationSettingsPage } from "../features/settings/notifications/NotificationSettingsPage.tsx";
import { PrivacySettingsPage } from "../features/settings/privacy/PrivacySettingsPage.tsx";
import { ScheduleSettingsPage } from "../features/settings/schedule/ScheduleSettingsPage.tsx";
import { StorageSettingsPage } from "../features/settings/storage/StorageSettingsPage.tsx";
import { StorageUsagePage } from "../features/settings/storage-usage/StorageUsagePage.tsx";
import { lazyWithChunkRecovery } from "../lib/platform/chunkRecovery.ts";
import { usePat } from "../lib/auth/canvasSession.ts";
import { getStoredDefaultStartTab } from "../lib/ui/preferences/preferencesStore.ts";
import { AppShell } from "./layout/AppShell.tsx";

const LazyWrappedPage = lazyWithChunkRecovery<Record<string, never>>(() =>
  import("../features/wrapped/WrappedPage.tsx").then((mod) => ({ default: mod.WrappedPage })),
);

function WrappedRouteFallback() {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090b] text-white"
      role="status"
      aria-live="polite"
    >
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-400/30 border-t-emerald-400" />
      <span className="sr-only">Cargando Wrapped...</span>
    </div>
  );
}

const START_TAB_PATHS: Readonly<Record<DefaultStartTab, string>> = {
  courses: "/",
  schedule: "/schedule",
  calendar: "/calendar",
  chat: "/chat",
};

let hasHandledInitialStartTab = false;

export function resetInitialStartTabRedirect(): void {
  hasHandledInitialStartTab = false;
}

function RootEntryRoute() {
  const [redirectTo] = useState<string | null>(() => {
    if (hasHandledInitialStartTab) {
      return null;
    }
    hasHandledInitialStartTab = true;
    const preferredTab = getStoredDefaultStartTab();
    if (preferredTab === "courses") {
      return null;
    }
    return START_TAB_PATHS[preferredTab] ?? null;
  });

  if (redirectTo) {
    return <Navigate to={redirectTo} replace />;
  }

  return <CoursesDashboardPage />;
}

function RootScrollLayout() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
    </>
  );
}

function UnauthenticatedEntry() {
  const [introAccepted, setIntroAccepted] = useState(false);

  return introAccepted ? (
    <OnboardingPage />
  ) : (
    <LandingPage onContinue={() => setIntroAccepted(true)} />
  );
}

function AuthGate() {
  const pat = usePat();
  const { pathname } = useLocation();

  useEffect(() => {
    if (pat && pathname !== "/") {
      hasHandledInitialStartTab = true;
    }
  }, [pat, pathname]);

  if (!pat) {
    if (pathname === "/privacy") {
      return <PrivacyPolicyPage standalone />;
    }
    if (pathname === "/terms") {
      return <TermsOfServicePage standalone />;
    }
    if (pathname === "/legal") {
      return <Navigate to="/privacy" replace />;
    }
    return <UnauthenticatedEntry />;
  }

  return <AppShell />;
}

export function createAppRoutes(): RouteObject[] {
  return createRoutesFromElements(
    <Route element={<RootScrollLayout />}>
      <Route element={<AuthGate />}>
        <Route path="/" element={<RootEntryRoute />} />
        <Route path="/courses/all" element={<AllCoursesPage />} />
        <Route path="/courses/:courseId/:section?" element={<CourseDetailPage />} />
        <Route path="/courses/:courseId/pages/:pageUrl" element={<CoursePageView />} />
        <Route
          path="/courses/:courseId/assignments/:assignmentId"
          element={<AssignmentDetailView />}
        />
        <Route path="/courses/:courseId/files/:fileId" element={<FileViewerPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/calendar/events/new" element={<CalendarEventDetailPage mode="create" />} />
        <Route path="/calendar/events/:eventUid" element={<CalendarEventDetailPage />} />
        <Route path="/schedule" element={<SchedulePage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/chat/:conversationId" element={<ChatPage />} />
        <Route path="/activity" element={<ActivityFeedPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/appearance" element={<AppearanceSettingsPage />} />
        <Route path="/settings/schedule" element={<ScheduleSettingsPage />} />
        <Route path="/settings/storage" element={<StorageSettingsPage />} />
        <Route path="/settings/storage/usage" element={<StorageUsagePage />} />
        <Route path="/settings/google-drive" element={<GoogleDriveSettingsPage />} />
        <Route path="/settings/grader" element={<GraderSettingsPage />} />
        <Route path="/settings/server-storage" element={<Navigate to="/settings" replace />} />
        <Route path="/settings/courses" element={<Navigate to="/settings/appearance" replace />} />
        <Route path="/settings/notifications" element={<NotificationSettingsPage />} />
        <Route path="/settings/ai" element={<AiSettingsPage />} />
        <Route path="/settings/mcp" element={<McpSettingsPage />} />
        <Route
          path="/settings/wrapped"
          element={
            <Suspense fallback={<WrappedRouteFallback />}>
              <LazyWrappedPage />
            </Suspense>
          }
        />
        <Route path="/settings/privacy" element={<PrivacySettingsPage />} />
        <Route path="/settings/about" element={<AboutSettingsPage />} />
        <Route path="/settings/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/settings/terms" element={<TermsOfServicePage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsOfServicePage />} />
        <Route path="/legal" element={<Navigate to="/settings/privacy-policy" replace />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/people/:personId" element={<PersonDetailPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Route>,
  );
}
