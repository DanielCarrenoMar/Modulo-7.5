import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { createElement, type SVGProps } from "react";
import { afterAll, afterEach, beforeAll, vi } from "vitest";

vi.mock("@phosphor-icons/react", () => {
  interface MockIconProps extends SVGProps<SVGSVGElement> {
    size?: number | string;
    weight?: string;
    mirrored?: boolean;
  }

  function createMockIcon(iconName: string) {
    return function MockPhosphorIcon({
      size,
      weight: _weight,
      mirrored: _mirrored,
      ...rest
    }: MockIconProps) {
      return createElement("svg", {
        "data-icon": iconName,
        "aria-hidden": "true",
        width: size,
        height: size,
        ...rest,
      });
    };
  }

  const iconNames = [
    "ArrowBendUpLeft",
    "ArrowClockwise",
    "ArrowCounterClockwise",
    "ArrowDown",
    "ArrowLeft",
    "ArrowSquareOut",
    "ArrowUp",
    "ArrowsClockwise",
    "ArrowsDownUp",
    "ArrowUpRight",
    "Article",
    "Bell",
    "BookOpen",
    "Books",
    "Calendar",
    "CalendarBlank",
    "CalendarCheck",
    "CalendarPlus",
    "CalendarX",
    "Camera",
    "Car",
    "CaretDown",
    "CaretLeft",
    "CaretRight",
    "CaretUp",
    "CellSignalFull",
    "ChalkboardTeacher",
    "ChartBar",
    "ChartPieSlice",
    "ChatCircleDots",
    "ChatCircleText",
    "ChatTeardropDots",
    "Check",
    "CheckCircle",
    "CheckSquare",
    "Checks",
    "CircleNotch",
    "Clock",
    "CloudArrowUp",
    "CloudCheck",
    "Code",
    "Compass",
    "Confetti",
    "Copy",
    "DotsThree",
    "DotsThreeVertical",
    "DownloadSimple",
    "Exam",
    "Eye",
    "EyeSlash",
    "File",
    "FileArrowDown",
    "FileAudio",
    "FileCode",
    "FileDoc",
    "FileImage",
    "FrameCorners",
    "FilePdf",
    "FilePlus",
    "FilePpt",
    "FileText",
    "FileVideo",
    "FileXls",
    "FileZip",
    "Fire",
    "Flag",
    "Folder",
    "FolderOpen",
    "GearSix",
    "GithubLogo",
    "Hamburger",
    "HardDrives",
    "Hash",
    "House",
    "Image",
    "Info",
    "Lightbulb",
    "Lightning",
    "Link",
    "LinkBreak",
    "MagnifyingGlass",
    "MapPin",
    "Medal",
    "Megaphone",
    "Minus",
    "MoonStars",
    "Notebook",
    "NotePencil",
    "PaintBrush",
    "Palette",
    "Paperclip",
    "PaperPlaneTilt",
    "Pause",
    "PawPrint",
    "PencilSimple",
    "Percent",
    "Play",
    "PlugsConnected",
    "Plus",
    "Quotes",
    "Rows",
    "ShareNetwork",
    "ShieldCheck",
    "SignOut",
    "SlidersHorizontal",
    "Smiley",
    "SoccerBall",
    "Sparkle",
    "SpeakerHigh",
    "SpeakerSlash",
    "SquaresFour",
    "Star",
    "SunHorizon",
    "TextB",
    "TextItalic",
    "TextStrikethrough",
    "Timer",
    "Trash",
    "Trophy",
    "UploadSimple",
    "Users",
    "UsersThree",
    "VideoCamera",
    "Warning",
    "WarningCircle",
    "X",
    "YoutubeLogo",
  ] as const;

  const exportsMap: Record<string, unknown> = { __esModule: true };
  for (const name of iconNames) {
    exportsMap[name] = createMockIcon(name);
  }
  return exportsMap;
});
import {
  initCalendarSyncSubscribers,
  resetCalendarSyncSubscribersForTests,
} from "../app/calendarSyncSubscribers.ts";
import { resetInitialStartTabRedirect } from "../app/router.tsx";
import { resetCanvasRequestScheduler } from "../lib/canvas/requestScheduler.ts";
import { clearActiveDatabaseForTests } from "../lib/sync/db.ts";
import { clearHeaderActivities } from "../lib/ui/headerActivity/headerActivityStore.ts";
import { clearToasts } from "../lib/ui/toast/toastStore.ts";
import {
  installMatchMediaMock,
  resetNavigatorOnline,
  resetNetworkConnection,
  resetStandaloneDisplayMode,
  resetSystemPrefersDark,
} from "./env.ts";
import { mswServer } from "./msw.ts";

installMatchMediaMock();
initCalendarSyncSubscribers();

if (typeof Element !== "undefined") {
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
}

beforeAll(() => {
  mswServer.listen({ onUnhandledFrame: "error" });
});

afterEach(async () => {
  cleanup();
  clearHeaderActivities();
  clearToasts();
  resetCanvasRequestScheduler();
  resetInitialStartTabRedirect();
  resetCalendarSyncSubscribersForTests();
  mswServer.resetHandlers();
  localStorage.clear();
  await clearActiveDatabaseForTests();
  document.documentElement.classList.remove("dark");
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute("data-palette");
  window.history.replaceState({}, "", "/");
  resetSystemPrefersDark();
  resetStandaloneDisplayMode();
  resetNavigatorOnline();
  resetNetworkConnection();
});

afterAll(() => {
  mswServer.close();
});
