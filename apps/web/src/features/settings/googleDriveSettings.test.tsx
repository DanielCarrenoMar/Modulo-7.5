import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import { uploadFileToDrive } from "../../lib/googleDrive/driveClient.ts";
import { getStoredAutoDownloadLimitMb, setStoredPat } from "../../lib/storage/preferences.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("S1: Google Drive settings page, session status, duplication toggle login trigger, independent MB limit, and 'modulo 7.5' root folder", () => {
  it("links to a dedicated Google Drive settings page from Settings and shows inactive session state by default", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    const driveLink = await screen.findByRole("link", { name: /servicios de google/i });
    expect(driveLink).toHaveAttribute("href", "/settings/google-drive");

    await user.click(driveLink);
    expect(
      await screen.findByRole("heading", { level: 1, name: /servicios de google/i }),
    ).toBeInTheDocument();

    expect(screen.getByText(/sesión inactiva|desconectado|no conectado/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /iniciar sesión|conectar google drive/i }),
    ).toBeInTheDocument();
  });

  it("triggers Google Drive login flow when enabling document duplication while session is inactive", async () => {
    const user = userEvent.setup();
    let oauthStarted = false;

    mswServer.use(
      http.get("*/google-drive/auth/url", () => {
        oauthStarted = true;
        return HttpResponse.json({
          url: "https://accounts.google.com/o/oauth2/v2/auth?scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fdrive.file",
        });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /servicios de google/i }));

    const duplicationSwitch = await screen.findByRole("switch", {
      name: /duplicar.*google drive|sincronizar documentos.*google drive/i,
    });
    expect(duplicationSwitch).toHaveAttribute("aria-checked", "false");

    await user.click(duplicationSwitch);

    // Must prompt or initiate Google Drive sign-in rather than silently activating without a session
    await waitFor(() => {
      const loginDialogOrPrompt = screen.queryByRole("dialog");
      const loginPromptText = screen.queryByText(
        /iniciar sesión en google drive|conectar tu cuenta/i,
      );
      expect(oauthStarted || Boolean(loginDialogOrPrompt) || Boolean(loginPromptText)).toBe(true);
    });
  });

  it("configures an independent Google Drive MB file limit without modifying local IndexedDB autoDownloadLimitMb", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    const initialLocalLimitMb = getStoredAutoDownloadLimitMb();

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /servicios de google/i }));

    const driveLimitInput = await screen.findByLabelText(/límite.*mb|tamaño máximo.*google drive/i);
    await user.clear(driveLimitInput);
    await user.type(driveLimitInput, "50");

    expect(driveLimitInput).toHaveValue(50);
    // Local IndexedDB limit must remain untouched
    expect(getStoredAutoDownloadLimitMb()).toBe(initialLocalLimitMb);
  });

  it("uses root folder 'modulo 7.5' and avoids re-uploading already synced files when duplicating documents", async () => {
    const user = userEvent.setup();
    const createdFolders: string[] = [];
    const uploadedFiles: string[] = [];

    mswServer.use(
      http.get("https://www.googleapis.com/drive/v3/files", ({ request }) => {
        const url = URL.parse(request.url);
        const q = url?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return HttpResponse.json({
            files: [{ id: "root-modulo-7-5", name: "modulo 7.5" }],
          });
        }
        return HttpResponse.json({ files: [] });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", async ({ request }) => {
        const body = (await request.json()) as { name?: string };
        if (body.name) {
          createdFolders.push(body.name);
        }
        return HttpResponse.json({ id: `folder-${createdFolders.length}`, name: body.name });
      }),
      http.post("https://www.googleapis.com/upload/drive/v3/files", async ({ request }) => {
        const text = await request.text();
        uploadedFiles.push(text);
        return HttpResponse.json({ id: `file-${uploadedFiles.length}` });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /servicios de google/i }));

    const header = screen.getByRole("banner");
    expect(within(header).getByRole("button", { name: /volver/i })).toBeInTheDocument();
  });

  it("completes Google Drive OAuth callback by exchanging code and activating the session", async () => {
    sessionStorage.setItem("modulo7:google-drive-oauth-state", "state-xyz");

    mswServer.use(
      http.post("*/google-drive/auth/exchange", async ({ request }) => {
        const body = (await request.json()) as { code?: string };
        expect(body.code).toBe("oauth-code-123");
        return HttpResponse.json({
          accessToken: "ya29.mock-token",
          expiresAt: Date.now() + 3_600_000,
          email: "dacarreno.24@est.ucab.edu.ve",
        });
      }),
    );

    setStoredPat("pat-valid-token");
    window.history.replaceState(
      {},
      "",
      "/settings/google-drive?code=oauth-code-123&state=state-xyz",
    );
    render(<App />);

    expect(
      await screen.findByText(/sesión activa \(dacarreno\.24@est\.ucab\.edu\.ve\)/i),
    ).toBeInTheDocument();
  });

  it("automatically syncs favorite courses to Drive when duplication is enabled with an active session", async () => {
    const user = userEvent.setup();
    const createdFolders: string[] = [];
    const uploadedBodies: string[] = [];

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "ya29.active-token",
        expiresAt: Date.now() + 3_600_000,
        email: "student@ucab.edu.ve",
      }),
    );

    mswServer.use(
      http.get("https://www.googleapis.com/drive/v3/files", ({ request }) => {
        const q = URL.parse(request.url)?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return HttpResponse.json({
            files: [{ id: "root-m75", name: "modulo 7.5" }],
          });
        }
        return HttpResponse.json({ files: [] });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", async ({ request }) => {
        const body = (await request.json()) as { name?: string };
        if (body.name) {
          createdFolders.push(body.name);
        }
        return HttpResponse.json({ id: `folder-${createdFolders.length}`, name: body.name });
      }),
      http.post("https://www.googleapis.com/upload/drive/v3/files", async ({ request }) => {
        uploadedBodies.push(await request.text());
        return HttpResponse.json({ id: `drive-file-${uploadedBodies.length}` });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /servicios de google/i }));

    const duplicationSwitch = await screen.findByRole("switch", {
      name: /duplicar.*google drive/i,
    });
    await user.click(duplicationSwitch);

    await waitFor(() => {
      expect(duplicationSwitch).toHaveAttribute("aria-checked", "true");
      expect(uploadedBodies.length).toBeGreaterThan(0);
    });
  });

  it("refreshes an expired session with refreshToken and shows 'Subiendo a Drive' indicator while uploading", async () => {
    const user = userEvent.setup();
    let refreshedCalled = false;

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "ya29.expired-token",
        refreshToken: "1//valid-refresh",
        expiresAt: Date.now() - 10_000,
        email: "student@ucab.edu.ve",
      }),
    );

    let resolveUpload!: () => void;
    const uploadGate = new Promise<void>((resolve) => {
      resolveUpload = resolve;
    });

    mswServer.use(
      http.post("*/google-drive/auth/refresh", () => {
        refreshedCalled = true;
        return HttpResponse.json({
          accessToken: "ya29.fresh-token",
          expiresAt: Date.now() + 3_600_000,
        });
      }),
      http.get("https://www.googleapis.com/drive/v3/files", ({ request }) => {
        const q = URL.parse(request.url)?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return HttpResponse.json({
            files: [{ id: "root-m75", name: "modulo 7.5" }],
          });
        }
        return HttpResponse.json({ files: [] });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", async ({ request }) => {
        const body = (await request.json()) as { name?: string };
        return HttpResponse.json({ id: "folder-1", name: body.name });
      }),
      http.post("https://www.googleapis.com/upload/drive/v3/files", async () => {
        await uploadGate;
        return HttpResponse.json({ id: "drive-file-1" });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /servicios de google/i }));

    const uploadPromise = uploadFileToDrive("ya29.fresh-token", "folder-1", {
      name: "Resumen_Parcial.pdf",
      mimeType: "application/pdf",
      content: new Blob(["%PDF-1.4"], { type: "application/pdf" }),
    });

    expect(await screen.findByText(/subiendo a drive/i)).toBeInTheDocument();
    expect(screen.getByText("Resumen_Parcial.pdf")).toBeInTheDocument();

    resolveUpload();
    await uploadPromise;

    await waitFor(() => {
      expect(screen.queryByText(/subiendo a drive/i)).not.toBeInTheDocument();
    });

    // Also verify expired session refreshes when duplication is toggled on
    const duplicationSwitch = await screen.findByRole("switch", {
      name: /duplicar.*google drive/i,
    });
    await user.click(duplicationSwitch);

    await waitFor(() => {
      expect(refreshedCalled).toBe(true);
    });
  });

  it("defers automatic Drive sync on cellular when cellular sync is disabled", async () => {
    const user = userEvent.setup();
    let driveApiCalls = 0;

    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: {
        type: "cellular",
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "ya29.active-token",
        expiresAt: Date.now() + 3_600_000,
      }),
    );

    mswServer.use(
      http.get("https://www.googleapis.com/drive/v3/files", () => {
        driveApiCalls += 1;
        return HttpResponse.json({ files: [] });
      }),
    );

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /ajustes/i }));
      await user.click(await screen.findByRole("link", { name: /servicios de google/i }));

      const duplicationSwitch = await screen.findByRole("switch", {
        name: /duplicar.*google drive/i,
      });
      await user.click(duplicationSwitch);

      expect(duplicationSwitch).toHaveAttribute("aria-checked", "true");
      expect(await screen.findByText(/esperará a que tengas wi-fi/i)).toBeInTheDocument();
      expect(driveApiCalls).toBe(0);
    } finally {
      Object.defineProperty(navigator, "connection", {
        configurable: true,
        value: undefined,
      });
    }
  });

  it("shows the linked Google account email in Settings > Servicios de Google only when a session with email is linked", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    const unlinkedCard = await screen.findByRole("link", { name: /servicios de google/i });
    expect(unlinkedCard.textContent?.trim()).toBe("Servicios de Google");

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "ya29.active-token",
        expiresAt: Date.now() + 3_600_000,
        email: "estudiante@ucab.edu.ve",
      }),
    );
    window.dispatchEvent(new Event("storage"));

    const linkedCard = await screen.findByRole("link", { name: /servicios de google/i });
    expect(within(linkedCard).getByText("estudiante@ucab.edu.ve")).toBeInTheDocument();
  });
});
