import "./styles.css";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Scene01PdfChip,
  Scene02Logo,
  Scene03SessionBoard,
  Scene05OfflineBoard,
  Scene06CourseTabs,
  Scene06PdfViewer,
  Scene07CalendarBoard,
  Scene07ScannerCard,
  Scene08PrivacyVault,
} from "./scenes/ScenesFirstHalf.tsx";
import {
  Scene09ScheduleBoard,
  Scene10PalettesBoard,
  Scene11ExternalRedirect,
  Scene11SubmissionsCard,
  Scene12SearchBoard,
  Scene13GraderCard,
  Scene13GraderLogos,
  Scene14DriveCard,
  Scene14NotebookModal,
  Scene15McpBridge,
  type Scene10Controller,
  type Scene14NotebookController,
} from "./scenes/ScenesSecondHalf.tsx";

export type PromoSceneKey =
  | "scene-01-pdf-chip"
  | "scene-02-logo"
  | "scene-03-session"
  | "scene-04-logo"
  | "scene-05-offline"
  | "scene-06-tabs"
  | "scene-06-pdf"
  | "scene-07-scanner"
  | "scene-07-calendar"
  | "scene-08-privacy"
  | "scene-09-schedule"
  | "scene-10-palettes"
  | "scene-11-submissions"
  | "scene-11-redirect"
  | "scene-12-search"
  | "scene-13-logo-m75"
  | "scene-13-logo-grader"
  | "scene-13-grader"
  | "scene-14-drive"
  | "scene-14-notebook"
  | "scene-15-mcp"
  | "scene-16-logo";

export interface MountResult {
  unmount: () => void;
  setPaletteAndRoute?: (paletteId: string, route: string) => void;
  setNotebookSelectedCount?: (count: number) => void;
}

export function mount(scene: PromoSceneKey, container: HTMLElement | null): MountResult {
  if (!container) {
    throw new Error(`M75PromoUI.mount: container not found for "${scene}"`);
  }

  const root = createRoot(container);
  let scene10Ctrl: Scene10Controller | null = null;
  let scene14Ctrl: Scene14NotebookController | null = null;

  let element: React.ReactElement;
  switch (scene) {
    case "scene-01-pdf-chip":
      element = <Scene01PdfChip />;
      break;
    case "scene-02-logo":
      element = <Scene02Logo size={84} color="#0a0a0a" />;
      break;
    case "scene-03-session":
      element = <Scene03SessionBoard />;
      break;
    case "scene-04-logo":
      element = <Scene02Logo size={68} color="#ffffff" />;
      break;
    case "scene-05-offline":
      element = <Scene05OfflineBoard />;
      break;
    case "scene-06-tabs":
      element = <Scene06CourseTabs />;
      break;
    case "scene-06-pdf":
      element = <Scene06PdfViewer />;
      break;
    case "scene-07-scanner":
      element = <Scene07ScannerCard />;
      break;
    case "scene-07-calendar":
      element = <Scene07CalendarBoard />;
      break;
    case "scene-08-privacy":
      element = <Scene08PrivacyVault />;
      break;
    case "scene-09-schedule":
      element = <Scene09ScheduleBoard />;
      break;
    case "scene-10-palettes":
      element = (
        <Scene10PalettesBoard
          onController={(ctrl) => {
            scene10Ctrl = ctrl;
          }}
        />
      );
      break;
    case "scene-11-submissions":
      element = <Scene11SubmissionsCard />;
      break;
    case "scene-11-redirect":
      element = <Scene11ExternalRedirect />;
      break;
    case "scene-12-search":
      element = <Scene12SearchBoard />;
      break;
    case "scene-13-logo-m75":
      element = <Scene13GraderLogos which="m75" />;
      break;
    case "scene-13-logo-grader":
      element = <Scene13GraderLogos which="grader" />;
      break;
    case "scene-13-grader":
      element = <Scene13GraderCard />;
      break;
    case "scene-14-drive":
      element = <Scene14DriveCard />;
      break;
    case "scene-14-notebook":
      element = (
        <Scene14NotebookModal
          onController={(ctrl) => {
            scene14Ctrl = ctrl;
          }}
        />
      );
      break;
    case "scene-15-mcp":
      element = <Scene15McpBridge />;
      break;
    case "scene-16-logo":
      element = <Scene02Logo size={68} color="#ffffff" />;
      break;
  }

  flushSync(() => {
    root.render(element);
  });

  return {
    unmount: () => {
      flushSync(() => {
        root.unmount();
      });
    },
    setPaletteAndRoute: (paletteId: string, route: string) => {
      if (!scene10Ctrl) return;
      flushSync(() => {
        scene10Ctrl?.setState(paletteId, route);
      });
    },
    setNotebookSelectedCount: (count: number) => {
      if (!scene14Ctrl) return;
      flushSync(() => {
        scene14Ctrl?.setSelectedCount(count);
      });
    },
  };
}
