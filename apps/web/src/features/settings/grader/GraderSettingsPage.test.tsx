import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authenticateWithPat } from "../../../test/helpers.ts";
import { getLinkedGraderFile } from "../../../lib/sync/graderService.ts";

interface MockPickerCall {
  query?: string;
  mimeTypes?: string;
  title?: string;
  oauthToken?: string;
  developerKey?: string;
  appId?: string;
  includeFolders?: boolean;
  selectFolderEnabled?: boolean;
}

function installMockGooglePicker(options: {
  result?: { action: "picked" | "cancel"; doc?: { id: string; name: string; mimeType?: string } };
  calls: MockPickerCall[];
}) {
  class MockDocsView {
    private readonly record: MockPickerCall;

    constructor() {
      this.record = {};
      options.calls.push(this.record);
    }

    setIncludeFolders(include: boolean) {
      this.record.includeFolders = include;
      return this;
    }

    setSelectFolderEnabled(enabled: boolean) {
      this.record.selectFolderEnabled = enabled;
      return this;
    }

    setMimeTypes(mimeTypes: string) {
      this.record.mimeTypes = mimeTypes;
      return this;
    }

    setQuery(query: string) {
      this.record.query = query;
      return this;
    }

    setMode() {
      return this;
    }
  }

  class MockPickerBuilder {
    private callback: ((data: { action: string; docs?: Array<{ id: string; name: string; mimeType?: string }> }) => void) | null =
      null;
    private record: MockPickerCall | null = null;

    addView() {
      this.record = options.calls.at(-1) ?? null;
      return this;
    }

    setOAuthToken(token: string) {
      if (this.record) {
        this.record.oauthToken = token;
      }
      return this;
    }

    setDeveloperKey(key: string) {
      if (this.record) {
        this.record.developerKey = key;
      }
      return this;
    }

    setAppId(appId: string) {
      if (this.record) {
        this.record.appId = appId;
      }
      return this;
    }

    setTitle(title: string) {
      if (this.record) {
        this.record.title = title;
      }
      return this;
    }

    setCallback(
      cb: (data: { action: string; docs?: Array<{ id: string; name: string; mimeType?: string }> }) => void,
    ) {
      this.callback = cb;
      return this;
    }

    enableFeature() {
      return this;
    }

    build() {
      return {
        setVisible: (visible: boolean) => {
          if (!visible || !this.callback || !options.result) {
            return;
          }
          this.callback({
            action: options.result.action,
            ...(options.result.doc ? { docs: [options.result.doc] } : {}),
          });
        },
      };
    }
  }

  window.google = {
    picker: {
      ViewId: { DOCS: "docs" },
      DocsViewMode: { LIST: "list" },
      Action: { PICKED: "picked", CANCEL: "cancel" },
      Feature: { NAV_HIDDEN: "nav_hidden" },
      DocsView: MockDocsView,
      PickerBuilder: MockPickerBuilder,
    },
  };
}

describe("Grader settings page and pre-filtered Google Picker", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    delete window.google;
    delete window.gapi;
    localStorage.removeItem("modulo7:grader-linked-files");
    localStorage.removeItem("modulo7:google-drive-session");
  });

  it("links to Grader from Settings > Extras and displays both prod and debug targets", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    const graderLink = await screen.findByRole("link", { name: /grader/i });
    expect(graderLink).toHaveAttribute("href", "/settings/grader");

    await user.click(graderLink);
    expect(await screen.findByRole("heading", { level: 1, name: /grader/i })).toBeInTheDocument();
    expect(
      screen.getByText("Grader com.app.grader/data/external_changes.json"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Grader com.app.grader.debug/data/external_changes.json"),
    ).toBeInTheDocument();
    expect(screen.getByText(/sesión inactiva/i)).toBeInTheDocument();
  });

  it("opens a pre-filtered Google Picker for external_changes.json and persists linked file per variant", async () => {
    vi.stubEnv("VITE_GOOGLE_API_KEY", "AIzaMockPickerKey");
    vi.stubEnv("VITE_GOOGLE_APP_ID", "123456789");

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "ya29.grader-token",
        expiresAt: Date.now() + 3_600_000,
        email: "student@ucab.edu.ve",
      }),
    );

    const calls: MockPickerCall[] = [];
    installMockGooglePicker({
      calls,
      result: {
        action: "picked",
        doc: {
          id: "file-prod-123",
          name: "external_changes.json",
          mimeType: "application/json",
        },
      },
    });

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    await user.click(screen.getByRole("button", { name: "Seleccionar archivo (Grader)" }));

    await waitFor(() => {
      expect(getLinkedGraderFile("prod")).toMatchObject({
        variant: "prod",
        fileId: "file-prod-123",
        name: "external_changes.json",
        folderPath: "Grader com.app.grader/data",
      });
    });
    expect(getLinkedGraderFile("debug")).toBeNull();

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      query: "external_changes.json",
      mimeTypes: "application/json",
      oauthToken: "ya29.grader-token",
      developerKey: "AIzaMockPickerKey",
      appId: "123456789",
      includeFolders: true,
      selectFolderEnabled: false,
      title: "Selecciona external_changes.json en Grader com.app.grader/data",
    });

    expect(await screen.findByText("Vinculado: external_changes.json")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /desvincular/i }));
    await waitFor(() => {
      expect(getLinkedGraderFile("prod")).toBeNull();
    });
  });

  it("uses the debug folder path when selecting Grader Debug", async () => {
    vi.stubEnv("VITE_GOOGLE_API_KEY", "AIzaMockPickerKey");

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "ya29.debug-token",
        expiresAt: Date.now() + 3_600_000,
      }),
    );

    const calls: MockPickerCall[] = [];
    installMockGooglePicker({
      calls,
      result: {
        action: "picked",
        doc: {
          id: "file-debug-456",
          name: "external_changes.json",
          mimeType: "application/json",
        },
      },
    });

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    await user.click(screen.getByRole("button", { name: "Seleccionar archivo (Grader Debug)" }));

    await waitFor(() => {
      expect(getLinkedGraderFile("debug")).toMatchObject({
        variant: "debug",
        fileId: "file-debug-456",
        name: "external_changes.json",
        folderPath: "Grader com.app.grader.debug/data",
      });
    });
    expect(calls[0]?.title).toBe(
      "Selecciona external_changes.json en Grader com.app.grader.debug/data",
    );
  });

  it("shows a clear error when VITE_GOOGLE_API_KEY is missing", async () => {
    vi.stubEnv("VITE_GOOGLE_API_KEY", "");

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "ya29.active-token",
        expiresAt: Date.now() + 3_600_000,
      }),
    );

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    await user.click(screen.getByRole("button", { name: "Seleccionar archivo (Grader)" }));

    expect(
      await screen.findByText(/falta configurar VITE_GOOGLE_API_KEY/i),
    ).toBeInTheDocument();
  });
});
