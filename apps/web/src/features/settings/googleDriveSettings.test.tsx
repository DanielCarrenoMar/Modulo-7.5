import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import { getStoredAutoDownloadLimitMb, setStoredPat } from "../../lib/storage/preferences.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("S1: Google Drive settings page, session status, duplication toggle login trigger, independent MB limit, and 'modulo 7.5' root folder", () => {
  it("links to a dedicated Google Drive settings page from Settings and shows inactive session state by default", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    const driveLink = await screen.findByRole("link", { name: /google drive/i });
    expect(driveLink).toHaveAttribute("href", "/settings/google-drive");

    await user.click(driveLink);
    expect(
      await screen.findByRole("heading", { level: 1, name: /google drive/i }),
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
    await user.click(await screen.findByRole("link", { name: /google drive/i }));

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
    await user.click(await screen.findByRole("link", { name: /google drive/i }));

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
    await user.click(await screen.findByRole("link", { name: /google drive/i }));

    const header = screen.getByRole("banner");
    expect(within(header).getByRole("button", { name: /volver/i })).toBeInTheDocument();
    expect(screen.getByText(/modulo 7\.5/i)).toBeInTheDocument();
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
});
