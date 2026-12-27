import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../../app/queryClient.ts";
import { createAppRoutes } from "../../../app/router.tsx";
import { setStoredPat } from "../../../lib/auth/canvasSession.ts";
import { authenticateWithPat } from "../../../test/helpers.ts";
import {
  getGraderIntegrations,
  getLinkedGraderFile,
  getReadyGraderIntegrations,
  getReadyGraderVariants,
} from "../../../lib/external/grader/graderService.ts";

function installActiveGoogleSession(): void {
  localStorage.setItem(
    "modulo7:google-drive-session",
    JSON.stringify({
      accessToken: "ya29.grader-token",
      expiresAt: Date.now() + 3_600_000,
      email: "student@ucab.edu.ve",
    }),
  );
  // Confirm Grader works without Google Drive document duplication enabled.
  localStorage.setItem("modulo7:google-drive-duplication-enabled", "false");
}

function installMockPickerQueue(
  responses: Array<Array<{ id: string; name: string; mimeType?: string }>>,
  featuresEnabled: string[] = [],
  appIdsUsed: string[] = [],
) {
  let callIndex = 0;

  class MockDocsView {
    setIncludeFolders() {
      return this;
    }
    setSelectFolderEnabled() {
      return this;
    }
    setMimeTypes() {
      return this;
    }
    setQuery() {
      return this;
    }
    setMode() {
      return this;
    }
  }

  class MockPickerBuilder {
    private callback:
      | ((data: { action: string; docs?: Array<{ id: string; name: string; mimeType?: string }> }) => void)
      | null = null;
    addView() {
      return this;
    }
    setOAuthToken() {
      return this;
    }
    setDeveloperKey() {
      return this;
    }
    setAppId(appId: string) {
      appIdsUsed.push(appId);
      return this;
    }
    setTitle() {
      return this;
    }
    enableFeature(feature: string) {
      featuresEnabled.push(feature);
      return this;
    }
    setCallback(
      cb: (data: {
        action: string;
        docs?: Array<{ id: string; name: string; mimeType?: string }>;
      }) => void,
    ) {
      this.callback = cb;
      return this;
    }
    build() {
      return {
        setVisible: (visible: boolean) => {
          if (visible && this.callback) {
            const docs = responses[callIndex] ?? [];
            callIndex += 1;
            this.callback({ action: "picked", docs });
          }
        },
      };
    }
  }

  window.google = {
    picker: {
      ViewId: { DOCS: "docs" },
      DocsViewMode: { LIST: "list" },
      Action: { PICKED: "picked", CANCEL: "cancel" },
      Feature: { NAV_HIDDEN: "nav_hidden", MULTISELECT_ENABLED: "multiselect_enabled" },
      DocsView: MockDocsView,
      PickerBuilder: MockPickerBuilder,
    },
  };
}

describe("Grader settings page with multi-integration 3-file grouping", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    delete window.google;
    delete window.gapi;
    localStorage.removeItem("modulo7:grader-integrations");
    localStorage.removeItem("modulo7:grader-linked-files");
    localStorage.removeItem("modulo7:grader-sync-config");
    localStorage.removeItem("modulo7:google-drive-session");
    localStorage.removeItem("modulo7:google-drive-duplication-enabled");
  });

  it("prompts for Google sign-in and hides integrations and sync options when Google session is inactive", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    const graderLink = await screen.findByRole("link", { name: /grader/i });
    expect(graderLink).toHaveAttribute("href", "/settings/grader");

    await user.click(graderLink);
    expect(await screen.findByRole("heading", { level: 1, name: /grader/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Iniciar sesión con Google" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Opciones de sincronización")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "Sincronizar materias" }),
    ).not.toBeInTheDocument();
  });

  it("blocks syncing until all 3 required files of an integration are selected, even with Google session active", async () => {
    vi.stubEnv("VITE_GOOGLE_API_KEY", "AIzaMockPickerKey");
    vi.stubEnv("VITE_GOOGLE_APP_ID", "681385455763");
    installActiveGoogleSession();
    installMockPickerQueue([
      [
        { id: "p-ext", name: "external_changes.json", mimeType: "application/json" },
        { id: "p-courses", name: "courses.json", mimeType: "application/json" },
      ],
      [{ id: "p-grades", name: "grades.json", mimeType: "application/json" }],
    ]);

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response("Forbidden", { status: 403 })),
    );

    // Initially 0 integrations -> courses switch disabled, evaluations option hidden
    expect(screen.getByRole("switch", { name: "Sincronizar materias" })).toBeDisabled();
    expect(
      screen.queryByRole("switch", { name: "Sincronizar evaluaciones" }),
    ).not.toBeInTheDocument();

    // Select only 2 of 3 files -> creates incomplete integration, sync still disabled
    await user.click(screen.getByRole("button", { name: "Agregar integración con Grader" }));
    expect(await screen.findByText("Incompleta (2/3)")).toBeInTheDocument();
    expect(getReadyGraderIntegrations()).toHaveLength(0);
    expect(screen.getByRole("switch", { name: "Sincronizar materias" })).toBeDisabled();

    // Pick the missing 3rd file -> integration becomes 3/3 and courses sync switch enables
    await user.click(screen.getByRole("button", { name: "Seleccionar grades.json" }));
    expect(await screen.findByText("Lista (3/3)")).toBeInTheDocument();
    expect(getReadyGraderIntegrations()).toHaveLength(1);
    expect(screen.getByRole("switch", { name: "Sincronizar materias" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Sincronizar ahora" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "Sincronizar evaluaciones" }),
    ).not.toBeInTheDocument();

    // Turning on courses sync reveals the single manual sync button and evaluations sync; turning it off hides both
    await user.click(screen.getByRole("switch", { name: "Sincronizar materias" }));
    expect(
      await screen.findByRole("button", { name: "Sincronizar ahora" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sincronizar materias ahora" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sincronizar evaluaciones ahora" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Sincronizar evaluaciones" }),
    ).toBeEnabled();
    await user.click(screen.getByRole("switch", { name: "Sincronizar materias" }));
    expect(
      screen.queryByRole("button", { name: "Sincronizar ahora" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "Sincronizar evaluaciones" }),
    ).not.toBeInTheDocument();
  });

  it("respects the evaluations toggle when clicking the single sync button", async () => {
    vi.stubEnv("VITE_GOOGLE_API_KEY", "AIzaMockPickerKey");
    vi.stubEnv("VITE_GOOGLE_APP_ID", "681385455763");
    installActiveGoogleSession();
    installMockPickerQueue([
      [
        { id: "p-ext", name: "external_changes.json", mimeType: "application/json" },
        { id: "p-courses", name: "courses.json", mimeType: "application/json" },
        { id: "p-grades", name: "grades.json", mimeType: "application/json" },
      ],
    ]);

    const graderSyncService = await import("../../../lib/external/grader/graderSyncService.ts");
    const callOrder: string[] = [];
    const coursesSpy = vi
      .spyOn(graderSyncService, "syncCurrentCoursesToGrader")
      .mockImplementation(async () => {
        callOrder.push("courses");
        return {
          integrationsSynced: [],
          variantsSynced: [],
          createdCount: 0,
          skippedCount: 0,
          errors: [],
        };
      });
    const evaluationsSpy = vi
      .spyOn(graderSyncService, "syncEvaluationsToGrader")
      .mockImplementation(async () => {
        callOrder.push("evaluations");
        return {
          integrationsSynced: [],
          variantsSynced: [],
          coursesCreatedCount: 0,
          createdCount: 0,
          skippedExistingCount: 0,
          ignoredWithoutWeightCount: 0,
          skippedOverWeightLimit: [],
          errors: [],
        };
      });

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    await user.click(screen.getByRole("button", { name: "Agregar integración con Grader" }));
    expect(await screen.findByText("Lista (3/3)")).toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: "Sincronizar materias" }));
    await waitFor(() => {
      expect(coursesSpy).toHaveBeenCalledTimes(1);
    });
    callOrder.length = 0;

    // With evaluations sync disabled, clicking "Sincronizar ahora" should only sync courses
    await user.click(await screen.findByRole("button", { name: "Sincronizar ahora" }));
    await waitFor(() => {
      expect(coursesSpy).toHaveBeenCalledTimes(2);
    });
    expect(evaluationsSpy).not.toHaveBeenCalled();
    expect(callOrder).toEqual(["courses"]);

    // Enabling evaluations sync runs evaluations sync; then clicking "Sincronizar ahora" syncs courses then evaluations
    await user.click(screen.getByRole("switch", { name: "Sincronizar evaluaciones" }));
    await waitFor(() => {
      expect(evaluationsSpy).toHaveBeenCalledTimes(1);
    });
    callOrder.length = 0;

    await user.click(await screen.findByRole("button", { name: "Sincronizar ahora" }));
    await waitFor(() => {
      expect(evaluationsSpy).toHaveBeenCalledTimes(2);
    });
    expect(callOrder).toEqual(["courses", "evaluations"]);
  });

  it("allows adding a second 3-file Grader integration (e.g. Grader Debug) so both sync together", async () => {
    vi.stubEnv("VITE_GOOGLE_API_KEY", "AIzaMockPickerKey");
    vi.stubEnv("VITE_GOOGLE_APP_ID", "681385455763");
    installActiveGoogleSession();
    const featuresEnabled: string[] = [];
    const appIdsUsed: string[] = [];
    installMockPickerQueue(
      [
        [
          { id: "main-ext", name: "external_changes.json", mimeType: "application/json" },
          { id: "main-courses", name: "courses.json", mimeType: "application/json" },
          { id: "main-grades", name: "grades.json", mimeType: "application/json" },
        ],
        [
          { id: "dbg-ext", name: "external_changes.json", mimeType: "application/json" },
          { id: "dbg-courses", name: "courses.json", mimeType: "application/json" },
          { id: "dbg-grades", name: "grades.json", mimeType: "application/json" },
        ],
      ],
      featuresEnabled,
      appIdsUsed,
    );

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response("Forbidden", { status: 403 })),
    );

    await user.click(screen.getByRole("button", { name: "Agregar integración con Grader" }));
    await waitFor(() => {
      expect(getReadyGraderIntegrations()).toHaveLength(1);
    });

    await user.click(screen.getByRole("button", { name: "Agregar otra integración" }));
    await waitFor(() => {
      expect(getReadyGraderIntegrations()).toHaveLength(2);
    });

    expect(featuresEnabled).toContain("multiselect_enabled");
    expect(appIdsUsed).toEqual(["681385455763", "681385455763"]);
    expect(screen.getByText("2 listas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Renombrar Grader" })).toBeInTheDocument();
    expect(screen.getByText("Grader 2")).toBeInTheDocument();
    expect(
      screen.getByText(/Las sincronizaciones se ejecutan a la vez sobre \(2\): Grader y Grader 2/i),
    ).toBeInTheDocument();

    // Rename second integration to "Grader Debug"
    await user.click(screen.getByRole("button", { name: "Renombrar Grader 2" }));
    const input = screen.getByRole("textbox", { name: "Nombre de la integración" });
    await user.clear(input);
    await user.type(input, "Grader Debug");
    await user.click(screen.getByRole("button", { name: "Guardar nombre" }));

    expect(
      await screen.findByRole("button", { name: "Renombrar Grader Debug" }),
    ).toBeInTheDocument();
    expect(getGraderIntegrations().map((item) => item.label)).toEqual(["Grader", "Grader Debug"]);
  });

  it("migrates legacy single-file localStorage shape to externalChanges slot", () => {
    localStorage.setItem(
      "modulo7:grader-linked-files",
      JSON.stringify({
        prod: {
          variant: "prod",
          fileId: "legacy-id",
          name: "external_changes.json",
          mimeType: "application/json",
          folderPath: "Grader com.app.grader/data",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
      }),
    );

    expect(getLinkedGraderFile("prod", "externalChanges")).toMatchObject({
      variant: "prod",
      fileKind: "externalChanges",
      fileId: "legacy-id",
    });
    expect(getReadyGraderVariants()).toEqual([]);
    expect(getReadyGraderIntegrations()).toHaveLength(0);
  });

  it("always navigates back to /settings when clicking Back, ignoring history", async () => {
    const user = userEvent.setup();
    setStoredPat("pat-valid-token");

    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ["/schedule", "/settings/grader"],
      initialIndex: 1,
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("heading", { level: 1, name: /grader/i })).toBeInTheDocument();

    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: /volver/i }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings");
    });
  });
});
