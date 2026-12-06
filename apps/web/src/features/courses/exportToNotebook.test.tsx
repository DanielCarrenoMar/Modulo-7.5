import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("S2: Export course to Notebook from CourseDetailPage", () => {
  it("renders an Export to Notebook button in CourseDetailPage", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByText("Ingeniería de Software II"));
    expect(
      await screen.findByRole("button", { name: /exportar.*notebook|cuaderno/i }),
    ).toBeInTheDocument();
  });

  it("reuses already-synced files inside 'modulo 7.5' without duplicating uploads when Drive duplication is enabled", async () => {
    const user = userEvent.setup();
    const createdFolders: Array<{ name: string; parents?: string[] }> = [];
    let uploadCalls = 0;

    // Pre-seed active Google Drive session + duplication enabled
    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({ accessToken: "fake-drive-token", expiresAt: Date.now() + 3600_000 }),
    );
    localStorage.setItem("modulo7:google-drive-duplication-enabled", "true");

    mswServer.use(
      http.get("https://www.googleapis.com/drive/v3/files", ({ request }) => {
        const url = URL.parse(request.url);
        const q = url?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return HttpResponse.json({
            files: [{ id: "root-m75", name: "modulo 7.5" }],
          });
        }
        if (q.includes("Ingeniería de Software II")) {
          return HttpResponse.json({
            files: [{ id: "course-folder-101", name: "Ingeniería de Software II" }],
          });
        }
        return HttpResponse.json({
          files: [
            {
              id: "synced-file-501",
              name: "Guia_Requisitos.pdf",
              mimeType: "application/pdf",
            },
          ],
        });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", async ({ request }) => {
        const body = (await request.json()) as { name: string; parents?: string[] };
        createdFolders.push(body);
        return HttpResponse.json({ id: `folder-${createdFolders.length}`, name: body.name });
      }),
      http.post("https://www.googleapis.com/upload/drive/v3/files", () => {
        uploadCalls += 1;
        return HttpResponse.json({ id: `uploaded-${uploadCalls}` });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByText("Ingeniería de Software II"));

    const exportButton = await screen.findByRole("button", {
      name: /exportar.*notebook|cuaderno/i,
    });
    createdFolders.length = 0;
    uploadCalls = 0;
    await user.click(exportButton);

    const confirmButton = screen.queryByRole("button", {
      name: /exportar|crear cuaderno|continuar/i,
    });
    if (confirmButton && confirmButton !== exportButton) {
      await user.click(confirmButton);
    }

    await waitFor(() => {
      expect(
        screen.getByText(/reutiliz|cuaderno listo|abrir notebooklm|exportado/i),
      ).toBeInTheDocument();
    });

    // Must NOT create a duplicate notebook folder or re-upload already synced files
    expect(createdFolders.some((folder) => /cuaderno|notebook/i.test(folder.name))).toBe(false);
    expect(uploadCalls).toBe(0);
  });

  it("creates a dedicated notebook folder inside 'modulo 7.5' and uploads selected documents when Drive duplication is inactive", async () => {
    const user = userEvent.setup();
    const createdFolders: Array<{ name: string; parents?: string[] }> = [];
    let uploadCalls = 0;

    // Active Drive session, but duplication is OFF
    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({ accessToken: "fake-drive-token", expiresAt: Date.now() + 3600_000 }),
    );
    localStorage.setItem("modulo7:google-drive-duplication-enabled", "false");

    mswServer.use(
      http.get("https://www.googleapis.com/drive/v3/files", ({ request }) => {
        const url = URL.parse(request.url);
        const q = url?.searchParams.get("q") ?? "";
        if (q.includes("modulo 7.5")) {
          return HttpResponse.json({
            files: [{ id: "root-m75", name: "modulo 7.5" }],
          });
        }
        return HttpResponse.json({ files: [] });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", async ({ request }) => {
        const body = (await request.json()) as { name: string; parents?: string[] };
        createdFolders.push(body);
        return HttpResponse.json({ id: `folder-${createdFolders.length}`, name: body.name });
      }),
      http.post("https://www.googleapis.com/upload/drive/v3/files", () => {
        uploadCalls += 1;
        return HttpResponse.json({ id: `uploaded-${uploadCalls}` });
      }),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByText("Ingeniería de Software II"));

    const exportButton = await screen.findByRole("button", {
      name: /exportar.*notebook|cuaderno/i,
    });
    createdFolders.length = 0;
    uploadCalls = 0;
    await user.click(exportButton);

    const confirmButton = screen.queryByRole("button", {
      name: /exportar|crear cuaderno|continuar/i,
    });
    if (confirmButton && confirmButton !== exportButton) {
      await user.click(confirmButton);
    }

    await waitFor(() => {
      expect(
        createdFolders.some(
          (folder) =>
            folder.parents?.includes("root-m75") &&
            /cuaderno|notebook/i.test(folder.name) &&
            /ingeniería de software ii/i.test(folder.name),
        ),
      ).toBe(true);
      expect(uploadCalls).toBeGreaterThan(0);
    });
  });
});
