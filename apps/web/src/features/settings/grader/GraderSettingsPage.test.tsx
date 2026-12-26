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
  getLinkedGraderFile,
  getReadyGraderVariants,
  setLinkedGraderFile,
} from "../../../lib/sync/graderService.ts";

function installActiveGoogleSession(): void {
  localStorage.setItem(
    "modulo7:google-drive-session",
    JSON.stringify({
      accessToken: "ya29.grader-token",
      expiresAt: Date.now() + 3_600_000,
      email: "student@ucab.edu.ve",
    }),
  );
}

function installMockMultiSelectPicker(
  docs: Array<{ id: string; name: string; mimeType?: string }>,
  featuresEnabled: string[],
) {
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
    private callback: ((data: { action: string; docs?: typeof docs }) => void) | null = null;
    addView() {
      return this;
    }
    setOAuthToken() {
      return this;
    }
    setDeveloperKey() {
      return this;
    }
    setAppId() {
      return this;
    }
    setTitle() {
      return this;
    }
    enableFeature(feature: string) {
      featuresEnabled.push(feature);
      return this;
    }
    setCallback(cb: (data: { action: string; docs?: typeof docs }) => void) {
      this.callback = cb;
      return this;
    }
    build() {
      return {
        setVisible: (visible: boolean) => {
          if (visible && this.callback) {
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

describe("Grader settings page with multi-select Google Picker (drive.file)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    delete window.google;
    delete window.gapi;
    localStorage.removeItem("modulo7:grader-linked-files");
    localStorage.removeItem("modulo7:grader-sync-config");
    localStorage.removeItem("modulo7:google-drive-session");
  });

  it("shows a single connection toggle without the 6 individual file picker buttons", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    const graderLink = await screen.findByRole("link", { name: /grader/i });
    expect(graderLink).toHaveAttribute("href", "/settings/grader");

    await user.click(graderLink);
    expect(await screen.findByRole("heading", { level: 1, name: /grader/i })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Activar conexión con Grader" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /seleccionar/i })).not.toBeInTheDocument();
    expect(screen.queryByText("Opciones de sincronización")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "Sincronizar materias con Grader" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "Sincronizar evaluaciones con Grader" }),
    ).not.toBeInTheDocument();
  });

  it("enables MULTISELECT_ENABLED and links all 3 files of a variant in a single step", async () => {
    vi.stubEnv("VITE_GOOGLE_API_KEY", "AIzaMockPickerKey");
    installActiveGoogleSession();

    const featuresEnabled: string[] = [];
    installMockMultiSelectPicker(
      [
        { id: "p-ext", name: "external_changes.json", mimeType: "application/json" },
        { id: "p-courses", name: "courses.json", mimeType: "application/json" },
        { id: "p-grades", name: "grades.json", mimeType: "application/json" },
      ],
      featuresEnabled,
    );

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Forbidden", { status: 403 }),
    );

    await user.click(screen.getByRole("switch", { name: "Activar conexión con Grader" }));

    await waitFor(() => {
      expect(getReadyGraderVariants()).toEqual(["prod"]);
    });
    expect(featuresEnabled).toContain("multiselect_enabled");
    expect(screen.getByText(/Conectado con Grader \(3 archivos\)/i)).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Sincronizar materias con Grader" })).toBeEnabled();
    expect(
      screen.getByRole("switch", { name: "Sincronizar evaluaciones con Grader" }),
    ).toBeEnabled();
  });

  it("shows a message when the picked files do not contain a complete 3-file Grader set", async () => {
    vi.stubEnv("VITE_GOOGLE_API_KEY", "AIzaMockPickerKey");
    installActiveGoogleSession();
    installMockMultiSelectPicker(
      [{ id: "other-1", name: "random.json", mimeType: "application/json" }],
      [],
    );

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    await user.click(screen.getByRole("switch", { name: "Activar conexión con Grader" }));

    const messages = await screen.findAllByText(
      "Primero tienes que activar la opción de sincronización con Google Drive en Grader.",
    );
    expect(messages.length).toBeGreaterThanOrEqual(1);
    expect(getReadyGraderVariants()).toEqual([]);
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
  });

  it("enables sync switches when a variant is already connected", async () => {
    setLinkedGraderFile({
      variant: "prod",
      fileKind: "externalChanges",
      fileId: "p-ext",
      name: "external_changes.json",
      mimeType: "application/json",
      folderPath: "Grader com.app.grader/data",
      linkedAt: "2026-12-01T00:00:00.000Z",
    });
    setLinkedGraderFile({
      variant: "prod",
      fileKind: "courses",
      fileId: "p-courses",
      name: "courses.json",
      mimeType: "application/json",
      folderPath: "Grader com.app.grader/data",
      linkedAt: "2026-12-01T00:00:00.000Z",
    });
    setLinkedGraderFile({
      variant: "prod",
      fileKind: "grades",
      fileId: "p-grades",
      name: "grades.json",
      mimeType: "application/json",
      folderPath: "Grader com.app.grader/data",
      linkedAt: "2026-12-01T00:00:00.000Z",
    });

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    expect(screen.getByText(/Conectado con Grader \(3 archivos\)/i)).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Sincronizar materias con Grader" })).toBeEnabled();
    expect(
      screen.getByRole("switch", { name: "Sincronizar evaluaciones con Grader" }),
    ).toBeEnabled();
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
