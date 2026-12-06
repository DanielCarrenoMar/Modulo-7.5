import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { saveCourseFiles, saveFileBlob } from "../../lib/storage/db.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("Export course to Gemini Notebook from CourseDetailPage", () => {
  it("opens a selection modal with downloaded and non-downloaded files, X/20 counter, and Select all capped at 20", async () => {
    const user = userEvent.setup();

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({ accessToken: "fake-google-token", expiresAt: Date.now() + 3600_000 }),
    );

    const twentyFiveFiles = Array.from({ length: 25 }, (_, index) => ({
      id: 900 + index,
      display_name: `Documento_${index + 1}.pdf`,
      filename: `documento_${index + 1}.pdf`,
      size: 1024 * (index + 1),
      "content-type": "application/pdf",
      url: `https://files.example.com/doc-${index + 1}.pdf`,
    }));

    mswServer.use(
      http.get("*/canvas/api/v1/courses/:courseId/files", () => {
        return HttpResponse.json(twentyFiveFiles);
      }),
    );

    await authenticateWithPat(user);
    await saveFileBlob({
      fileId: 900,
      courseId: 101,
      blob: new Blob(["pdf-content"], { type: "application/pdf" }),
      mimeType: "application/pdf",
      sizeBytes: 11,
      displayName: "Documento_1.pdf",
      filename: "documento_1.pdf",
      updatedAt: new Date().toISOString(),
    });

    await user.click(screen.getByText("Ingeniería de Software II"));

    const exportButton = await screen.findByRole("button", {
      name: /exportar.*notebook|cuaderno/i,
    });
    await user.click(exportButton);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("0/20")).toBeInTheDocument();
    expect(within(dialog).getByText("Documento_1.pdf")).toBeInTheDocument();
    expect(within(dialog).getByText("Documento_25.pdf")).toBeInTheDocument();
    expect(within(dialog).getByText(/^Descargado/)).toBeInTheDocument();
    expect(within(dialog).getAllByText(/sin descargar/i).length).toBeGreaterThan(0);

    await user.click(within(dialog).getByRole("button", { name: /seleccionar todos/i }));
    expect(within(dialog).getByText("20/20")).toBeInTheDocument();

    const checkboxes = within(dialog).getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(25);
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[19]).toBeChecked();
    expect(checkboxes[20]).not.toBeChecked();
    expect(checkboxes[20]).toBeDisabled();
  });

  it("creates a Gemini Notebook via the worker proxy without touching Google Drive and shows direct notebook link", async () => {
    const user = userEvent.setup();
    let driveCalls = 0;
    let createNotebookBody: { display_name?: string } | null = null;
    const uploadedSources: string[] = [];
    const createdTextSources: Array<{ displayName?: string }> = [];

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({ accessToken: "fake-google-token", expiresAt: Date.now() + 3600_000 }),
    );

    const courseFiles = [
      {
        id: 9501,
        display_name: "Guia_Requisitos.pdf",
        filename: "guia_requisitos.pdf",
        size: 2048,
        "content-type": "application/pdf",
        url: "https://files.example.com/guia.pdf",
      },
      {
        id: 9502,
        display_name: "Apuntes_Clase.txt",
        filename: "apuntes_clase.txt",
        size: 100 * 1024 * 1024,
        "content-type": "text/plain",
        url: "",
      },
    ];

    mswServer.use(
      http.get("https://www.googleapis.com/drive/v3/files", () => {
        driveCalls += 1;
        return HttpResponse.json({ files: [] });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", () => {
        driveCalls += 1;
        return HttpResponse.json({ id: "should-not-create" });
      }),
      http.get("*/canvas/api/v1/courses/:courseId/files", () => {
        return HttpResponse.json(courseFiles);
      }),
      http.post("*/notebook/notebooks", async ({ request }) => {
        createNotebookBody = (await request.json()) as { display_name?: string };
        return HttpResponse.json({
          name: "notebooks/550e8400-e29b-41d4-a716-446655440000",
          displayName: createNotebookBody.display_name ?? "Cuaderno",
          createTime: "2026-12-06T12:00:00Z",
        });
      }),
      http.post("*/notebook/notebooks/:notebookId/sources/upload", ({ request }) => {
        const url = URL.parse(request.url);
        uploadedSources.push(url?.searchParams.get("displayName") ?? "");
        return HttpResponse.json({ name: "notebooks/550e8400/sources/s1", state: "PROCESSING" });
      }),
      http.post("*/notebook/notebooks/:notebookId/sources", async ({ request }) => {
        const body = (await request.json()) as { displayName?: string };
        createdTextSources.push(body);
        return HttpResponse.json({ name: "notebooks/550e8400/sources/s2", state: "ACTIVE" });
      }),
    );

    await authenticateWithPat(user);
    await saveCourseFiles(101, courseFiles, {});
    await saveFileBlob({
      fileId: 9501,
      courseId: 101,
      blob: new Blob(["pdf-bytes"], { type: "application/pdf" }),
      mimeType: "application/pdf",
      sizeBytes: 9,
      displayName: "Guia_Requisitos.pdf",
      filename: "guia_requisitos.pdf",
      updatedAt: new Date().toISOString(),
    });

    await user.click(screen.getByText("Ingeniería de Software II"));
    await user.click(await screen.findByRole("button", { name: /exportar.*notebook|cuaderno/i }));

    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /seleccionar todos/i }));
    expect(within(dialog).getByText("2/20")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /crear cuaderno/i }));

    await waitFor(() => {
      const link = screen.getByRole("link", { name: /abrir cuaderno/i });
      expect(link).toHaveAttribute(
        "href",
        "https://notebooklm.google.com/notebook/550e8400-e29b-41d4-a716-446655440000",
      );
    });

    expect(driveCalls).toBe(0);
    expect(createNotebookBody).toEqual({ display_name: "Cuaderno - Ingeniería de Software II" });
    expect(uploadedSources).toEqual(["Guia_Requisitos.pdf"]);
    expect(createdTextSources).toHaveLength(1);
    expect(createdTextSources[0]?.displayName).toBe("Apuntes_Clase.txt");
  });
});
