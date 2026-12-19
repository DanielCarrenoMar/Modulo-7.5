import { fixtureFilesByCourse, fixtureModulesByCourse } from "@modulo7/shared/fixtures";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { recordRecentFile } from "../../lib/domain/recentFilesStore.ts";
import { authenticateWithPat, createMinimalPdfBytes } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("dashboard recent files section", () => {
  it("shows an empty state below the course cards when no files have been opened yet", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user, "pat-recent-empty");

    const coursesList = await screen.findByTestId("courses-tabs-view");
    const recentSection = await screen.findByTestId("recent-files-section");
    expect(
      Boolean(
        coursesList.compareDocumentPosition(recentSection) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(
      within(recentSection).getByText(/aún no has abierto ningún archivo/i),
    ).toBeInTheDocument();
  });

  it("shows up to 4 most recently opened files below the course cards and navigates on click", async () => {
    const user = userEvent.setup();
    const extraFiles = [
      {
        id: 8101,
        display_name: "Resumen Unidad 1.pdf",
        filename: "resumen-u1.pdf",
        "content-type": "application/pdf",
        url: "https://modulo7.ucab.edu.ve/files/8101/download?download_frd=1",
        size: 12_000,
        updated_at: "2026-10-01T10:00:00Z",
      },
      {
        id: 8102,
        display_name: "Resumen Unidad 2.pdf",
        filename: "resumen-u2.pdf",
        "content-type": "application/pdf",
        url: "https://modulo7.ucab.edu.ve/files/8102/download?download_frd=1",
        size: 12_000,
        updated_at: "2026-10-02T10:00:00Z",
      },
      {
        id: 8103,
        display_name: "Resumen Unidad 3.pdf",
        filename: "resumen-u3.pdf",
        "content-type": "application/pdf",
        url: "https://modulo7.ucab.edu.ve/files/8103/download?download_frd=1",
        size: 12_000,
        updated_at: "2026-10-03T10:00:00Z",
      },
      {
        id: 8104,
        display_name: "Resumen Unidad 4.pdf",
        filename: "resumen-u4.pdf",
        "content-type": "application/pdf",
        url: "https://modulo7.ucab.edu.ve/files/8104/download?download_frd=1",
        size: 12_000,
        updated_at: "2026-10-04T10:00:00Z",
      },
      {
        id: 8105,
        display_name: "Resumen Unidad 5.pdf",
        filename: "resumen-u5.pdf",
        "content-type": "application/pdf",
        url: "https://modulo7.ucab.edu.ve/files/8105/download?download_frd=1",
        size: 12_000,
        updated_at: "2026-10-05T10:00:00Z",
      },
    ];

    const baseModules = fixtureModulesByCourse[101] ?? [];
    const firstModule = baseModules[0]!;

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/files", () =>
        HttpResponse.json([...(fixtureFilesByCourse[101] ?? []), ...extraFiles]),
      ),
      http.get("*/canvas/api/v1/courses/101/modules", () =>
        HttpResponse.json([
          {
            ...firstModule,
            items: [
              ...(firstModule.items ?? []),
              ...extraFiles.map((file, index) => ({
                id: 5100 + index,
                module_id: firstModule.id,
                position: 20 + index,
                title: file.display_name,
                type: "File" as const,
                content_id: file.id,
                html_url: `https://modulo7.ucab.edu.ve/courses/101/files/${file.id}`,
              })),
            ],
          },
        ]),
      ),
      http.get("*/canvas/download", () => {
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    await authenticateWithPat(user, "pat-recent-files");

    // Pre-populate 4 earlier files, then open a 5th one through the real FileViewerPage flow.
    for (const file of extraFiles.slice(0, 4)) {
      recordRecentFile({
        fileId: file.id,
        courseId: 101,
        displayName: file.display_name,
        courseName: "Ingeniería de Software II",
      });
    }

    const coursesList = await screen.findByTestId("courses-tabs-view");
    const recentSection = await screen.findByTestId("recent-files-section");

    // Verify recent files section is rendered below the course cards
    expect(
      Boolean(
        coursesList.compareDocumentPosition(recentSection) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);

    const initialLinks = within(recentSection).getAllByRole("link");
    expect(initialLinks).toHaveLength(4);
    expect(initialLinks[0]).toHaveTextContent("Resumen Unidad 4.pdf");
    expect(initialLinks[3]).toHaveTextContent("Resumen Unidad 1.pdf");

    // Open the 5th file from the course module
    await user.click(within(coursesList).getByRole("link", { name: /Ingeniería de Software II/i }));
    await user.click(await screen.findByRole("tab", { name: /módulos/i }));
    const moduleToggle = await screen.findByRole("button", {
      name: /Unidad 1: Arquitectura y Requisitos/i,
    });
    if (moduleToggle.getAttribute("aria-expanded") !== "true") {
      await user.click(moduleToggle);
    }
    await user.click(await screen.findByRole("link", { name: /Resumen Unidad 5\.pdf/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /abrir \/ compartir/i })).toBeInTheDocument();
    });

    // Return to dashboard and verify max 4 files with the newly opened one first
    await user.click(screen.getByRole("link", { name: /inicio|materias/i }));

    const updatedSection = await screen.findByTestId("recent-files-section");
    const updatedLinks = within(updatedSection).getAllByRole("link");
    expect(updatedLinks).toHaveLength(4);
    expect(updatedLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/courses/101/files/8105",
      "/courses/101/files/8104",
      "/courses/101/files/8103",
      "/courses/101/files/8102",
    ]);
    expect(within(updatedSection).queryByText("Resumen Unidad 1.pdf")).not.toBeInTheDocument();

    // Clicking a recent file opens it in the file viewer
    await user.click(updatedLinks[1]!);
    expect(
      await screen.findByRole("heading", { name: /Resumen Unidad 4\.pdf/i }),
    ).toBeInTheDocument();
  });

  it("displays a course-colored left bar on each recent file row", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/colors", () =>
        HttpResponse.json({
          custom_colors: {
            course_101: "#D62927",
            course_102: "#7C3AED",
          },
        }),
      ),
    );

    await authenticateWithPat(user, "pat-recent-colors");

    recordRecentFile({
      fileId: 9101,
      courseId: 101,
      displayName: "Ingles IT Week 1.pdf",
      courseName: "Inglés",
    });
    recordRecentFile({
      fileId: 9102,
      courseId: 102,
      displayName: "Introduccion.pdf",
      courseName: "Redes de Comunicación de Datos",
    });

    const recentSection = await screen.findByTestId("recent-files-section");
    const items = await within(recentSection).findAllByRole("listitem");
    expect(items).toHaveLength(2);

    await waitFor(() => {
      expect(items[0]).toHaveAttribute("data-course-color", "#7C3AED");
      expect(items[1]).toHaveAttribute("data-course-color", "#D62927");
    });
    expect(items[0]).toHaveClass("recent-file-row");
    expect(items[1]).toHaveClass("recent-file-row");
    expect(items[0]?.style.getPropertyValue("--course-color")).toBe("#7C3AED");
    expect(items[1]?.style.getPropertyValue("--course-color")).toBe("#D62927");
  });
});
