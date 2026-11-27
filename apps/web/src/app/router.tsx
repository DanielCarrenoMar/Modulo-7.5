import { Navigate, Route, Routes } from "react-router";
import { ActivityFeedPage } from "../features/activity/ActivityFeedPage.tsx";
import { OnboardingPage } from "../features/auth/OnboardingPage.tsx";
import { CalendarPage } from "../features/calendar/CalendarPage.tsx";
import { AllCoursesPage } from "../features/courses/AllCoursesPage.tsx";
import { AssignmentDetailView } from "../features/courses/AssignmentDetailView.tsx";
import { CourseDetailPage } from "../features/courses/CourseDetailPage.tsx";
import { CoursePageView } from "../features/courses/CoursePageView.tsx";
import { CoursesDashboardPage } from "../features/courses/CoursesDashboardPage.tsx";
import { FileViewerPage } from "../features/files/FileViewerPage.tsx";
import { SearchPage } from "../features/search/SearchPage.tsx";
import { SettingsPage } from "../features/settings/SettingsPage.tsx";
import { usePat } from "../lib/storage/preferences.ts";
import { AppShell } from "./layout/AppShell.tsx";

export function AppRoutes() {
  const pat = usePat();

  if (!pat) {
    return (
      <Routes>
        <Route path="*" element={<OnboardingPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<CoursesDashboardPage />} />
        <Route path="/courses/all" element={<AllCoursesPage />} />
        <Route path="/courses/:courseId/:section?" element={<CourseDetailPage />} />
        <Route path="/courses/:courseId/pages/:pageUrl" element={<CoursePageView />} />
        <Route
          path="/courses/:courseId/assignments/:assignmentId"
          element={<AssignmentDetailView />}
        />
        <Route path="/courses/:courseId/files/:fileId" element={<FileViewerPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/activity" element={<ActivityFeedPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
