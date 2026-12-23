import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { saveCourseFiles, saveFileBlob } from "../../lib/sync/db.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("Export course to Gemini Notebook from CourseDetailPage", () => {
  it("shows a message requiring a Google account and navigates directly to /settings/google-drive when unlinked", async () => {
    const user = userEvent.setup();

    await authenticateWithPat(user);
    await user.click(screen.getByText("Ingeniería de Software II"));

    const moreOptionsButton = await screen.findByRole("button", { name: /más opciones/i });
    expect(
      screen.queryByRole("button", { name: /exportar.*notebook|cuaderno/i }),
    ).not.toBeInTheDocument();
    await user.click(moreOptionsButton);
    const exportMenuItem = await screen.findByRole("menuitem", {
      name: /exportar.*notebook|cuaderno/i,
    });
    await user.click(exportMenuItem);

    expect(
      await screen.findByText("Se requiere vincular una cuenta de Google."),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { level: 1, name: /servicios de google/i }),
    ).toBeInTheDocument();
  });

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
      http.get("*/canvas/api/v1/courses/:courseId/modules", () => {
        return HttpResponse.json([
          {
            id: 1,
            name: "Módulo 1: Fundamentos",
            position: 1,
            items: [
              {
                id: 1001,
                title: "Documento_1.pdf",
                position: 1,
                type: "File",
                content_id: 900,
              },
            ],
          },
        ]);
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

    await user.click(await screen.findByRole("button", { name: /más opciones/i }));
    await user.click(
      await screen.findByRole("menuitem", { name: /exportar.*notebook|cuaderno/i }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("M75-101-")).toBeInTheDocument();
    expect(within(dialog).getByRole("textbox", { name: /nombre del cuaderno/i })).toHaveValue(
      "Ingeniería de Software II",
    );
    expect(within(dialog).queryByText(/selecciona hasta 20 archivos/i)).not.toBeInTheDocument();
    expect(within(dialog).getByText("0/20")).toBeInTheDocument();
    expect(within(dialog).getByText("Módulo 1: Fundamentos")).toBeInTheDocument();
    expect(within(dialog).getByText("Otros archivos")).toBeInTheDocument();
    expect(within(dialog).getByText("Documento_25.pdf")).toBeInTheDocument();
    expect(within(dialog).getAllByText(/sin descargar/i).length).toBeGreaterThan(0);

    // Collapsible module card uses the same expanded state as Modules (collapsed by default)
    const moduleToggle = within(dialog).getByRole("button", { name: /módulo 1: fundamentos/i });
    expect(moduleToggle).toHaveAttribute("aria-expanded", "false");
    expect(within(dialog).queryByText("Documento_1.pdf")).not.toBeInTheDocument();
    await user.click(moduleToggle);
    expect(moduleToggle).toHaveAttribute("aria-expanded", "true");
    expect(within(dialog).getByText("Documento_1.pdf")).toBeInTheDocument();
    expect(within(dialog).getByText(/^Descargado · 1\.0 KB$/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /seleccionar todos/i }));
    expect(within(dialog).getByText("20/20")).toBeInTheDocument();

    const checkboxes = within(dialog).getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(25);
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[19]).toBeChecked();
    expect(checkboxes[20]).not.toBeChecked();
    expect(checkboxes[20]).toBeDisabled();

    const searchInput = within(dialog).getByRole("searchbox", { name: /buscar archivos/i });
    await user.type(searchInput, "Documento_25");
    expect(within(dialog).getByText("Documento_25.pdf")).toBeInTheDocument();
    expect(within(dialog).queryByText("Documento_1.pdf")).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /limpiar búsqueda/i }));
    expect(within(dialog).getByText("Documento_1.pdf")).toBeInTheDocument();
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
    await user.click(await screen.findByRole("button", { name: /más opciones/i }));
    await user.click(
      await screen.findByRole("menuitem", { name: /exportar.*notebook|cuaderno/i }),
    );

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
    expect(createNotebookBody).toEqual({ display_name: "M75-101-Ingeniería de Software II" });
    expect(uploadedSources).toEqual(["Guia_Requisitos.pdf"]);
    expect(createdTextSources).toHaveLength(1);
    expect(createdTextSources[0]?.displayName).toBe("Apuntes_Clase.txt");
  });

  it("uploads files to Google Drive and opens notebook.google.com/notebook/creating for enterprise/Workspace accounts", async () => {
    const user = userEvent.setup();
    let notebookApiCalls = 0;
    const createdFolders: Array<{ name?: string }> = [];
    const uploadedDriveFiles: string[] = [];
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "fake-google-token",
        expiresAt: Date.now() + 3600_000,
        email: "estudiante@est.ucab.edu.ve",
      }),
    );

    const courseFiles = [
      {
        id: 9601,
        display_name: "Clase_1.pdf",
        filename: "clase_1.pdf",
        size: 1024,
        "content-type": "application/pdf",
        url: "https://files.example.com/clase1.pdf",
      },
    ];

    mswServer.use(
      http.get("*/canvas/api/v1/courses/:courseId/files", () => {
        return HttpResponse.json(courseFiles);
      }),
      http.post("*/notebook/notebooks", () => {
        notebookApiCalls += 1;
        return HttpResponse.json({ error: "Should not be called" }, { status: 500 });
      }),
      http.get("https://www.googleapis.com/drive/v3/files", () => {
        return HttpResponse.json({ files: [] });
      }),
      http.post("https://www.googleapis.com/drive/v3/files", async ({ request }) => {
        const body = (await request.json()) as { name?: string };
        createdFolders.push(body);
        return HttpResponse.json({ id: `folder-${body.name ?? "root"}`, name: body.name });
      }),
      http.post("https://www.googleapis.com/upload/drive/v3/files", async ({ request }) => {
        const rawBody = await request.text();
        const match = rawBody.match(/"name":"([^"]+)"/);
        if (match?.[1]) {
          uploadedDriveFiles.push(match[1]);
        }
        return HttpResponse.json({ id: "drive-file-1", name: match?.[1] ?? "file" });
      }),
    );

    try {
      await authenticateWithPat(user);
      await saveCourseFiles(101, courseFiles, {});
      await saveFileBlob({
        fileId: 9601,
        courseId: 101,
        blob: new Blob(["pdf-bytes"], { type: "application/pdf" }),
        mimeType: "application/pdf",
        sizeBytes: 9,
        displayName: "Clase_1.pdf",
        filename: "clase_1.pdf",
        updatedAt: new Date().toISOString(),
      });

      await user.click(screen.getByText("Ingeniería de Software II"));
      await user.click(await screen.findByRole("button", { name: /más opciones/i }));
      await user.click(
        await screen.findByRole("menuitem", { name: /exportar.*notebook|cuaderno/i }),
      );

      const dialog = await screen.findByRole("dialog");
      await user.click(within(dialog).getByRole("button", { name: /seleccionar todos/i }));
      await user.click(within(dialog).getByRole("button", { name: /crear cuaderno/i }));

      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(
        /sin permisos de la institución no se puede crear directamente el cuaderno, subiendo a drive y pasando link en su lugar/i,
      );

      await waitFor(() => {
        expect(openSpy).toHaveBeenCalledWith(
          "https://notebook.google.com/notebook",
          "_blank",
          "noopener,noreferrer",
        );
      });

      const link = await screen.findByRole("link", { name: /abrir cuaderno/i });
      expect(link).toHaveAttribute("href", "https://notebook.google.com/notebook");
      expect(notebookApiCalls).toBe(0);
      expect(createdFolders.map((folder) => folder.name)).toEqual([
        "modulo 7.5",
        "Ingeniería de Software II",
      ]);
      expect(uploadedDriveFiles).toEqual(["Clase_1.pdf"]);
    } finally {
      openSpy.mockRestore();
    }
  });
});
