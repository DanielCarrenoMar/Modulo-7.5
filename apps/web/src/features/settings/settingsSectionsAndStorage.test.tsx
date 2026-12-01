import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { saveFavoriteCourses, saveFileBlob, saveImageBlob } from "../../lib/storage/db.ts";
import { authenticateWithPat } from "../../test/helpers.ts";

describe("Telegram-inspired Settings sections, detailed storage viewer, and header navigation", () => {
  it("divides Settings into icon-and-title sections and shows Telegram-style back navigation in header on subpages", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    expect(screen.getByRole("heading", { level: 1, name: "Ajustes" })).toBeInTheDocument();

    const appearanceLink = screen.getByRole("link", { name: /apariencia/i });
    const storageLink = screen.getByRole("link", { name: /almacenamiento local/i });
    const serverStorageSwitch = screen.getByRole("switch", { name: /almacenamiento remoto/i });
    const coursesViewLink = screen.getByRole("link", { name: /vista de materias/i });
    const privacyLink = screen.getByRole("link", { name: /sesión y privacidad/i });

    expect(screen.queryByText(/paletas de colores locales/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/bloques con portada/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/token local y cierre/i)).not.toBeInTheDocument();

    for (const sectionLink of [appearanceLink, storageLink, coursesViewLink, privacyLink]) {
      expect(sectionLink).toBeInTheDocument();
      expect(sectionLink.querySelector("svg")).not.toBeNull();
    }
    expect(serverStorageSwitch).toBeInTheDocument();
    expect(serverStorageSwitch).toHaveAttribute("aria-checked", "false");
    expect(
      screen.getByText("v1.0.0-Beta. Desarrollada por Daniel Carreño y Juan Acevedo"),
    ).toBeInTheDocument();

    await user.click(storageLink);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Almacenamiento local" }),
    ).toBeInTheDocument();

    const header = screen.getByRole("banner");
    const backButton = within(header).getByRole("button", { name: /volver/i });
    expect(backButton).toBeInTheDocument();

    await user.click(backButton);
    expect(await screen.findByRole("heading", { level: 1, name: "Ajustes" })).toBeInTheDocument();
  });

  it("displays courses and files inside each course sorted from largest to smallest in Storage Usage and supports deleting individual files", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await saveFavoriteCourses([
      {
        id: 201,
        name: "Curso Pequeño",
        course_code: "CP-1",
        is_favorite: true,
      },
      {
        id: 202,
        name: "Curso Grande",
        course_code: "CG-1",
        is_favorite: true,
      },
    ]);

    const now = "2026-10-15T12:00:00Z";
    await saveFileBlob({
      fileId: 9101,
      courseId: 201,
      blob: new Blob([new Uint8Array(1024)]),
      sizeBytes: 50_000,
      mimeType: "application/pdf",
      displayName: "Resumen Corto.pdf",
      filename: "resumen-corto.pdf",
      updatedAt: now,
    });
    await saveFileBlob({
      fileId: 9201,
      courseId: 202,
      blob: new Blob([new Uint8Array(1024)]),
      sizeBytes: 200_000,
      mimeType: "application/pdf",
      displayName: "Guía Mediana.pdf",
      filename: "guia-mediana.pdf",
      updatedAt: now,
    });
    await saveFileBlob({
      fileId: 9202,
      courseId: 202,
      blob: new Blob([new Uint8Array(1024)]),
      sizeBytes: 1_500_000,
      mimeType: "application/pdf",
      displayName: "Libro Completo.pdf",
      filename: "libro-completo.pdf",
      updatedAt: now,
    });
    await saveImageBlob({
      url: "https://modulo7.ucab.edu.ve/images/courses/202-diagrama.png",
      courseId: 202,
      blob: new Blob([new Uint8Array(512)]),
      sizeBytes: 25_000,
      mimeType: "image/png",
      updatedAt: now,
    });

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /almacenamiento local/i }));
    await user.click(await screen.findByRole("link", { name: /uso de almacenamiento/i }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Uso de almacenamiento" }),
    ).toBeInTheDocument();

    const coursesList = await screen.findByTestId("storage-courses-list");
    const courseButtons = within(coursesList).getAllByRole("button", {
      expanded: false,
      name: /Curso (?:Grande|Pequeño)/i,
    });
    expect(courseButtons.map((btn) => btn.textContent)).toEqual([
      expect.stringContaining("Curso Grande"),
      expect.stringContaining("Curso Pequeño"),
    ]);

    // Expand "Curso Grande" to inspect its files ordered largest to smallest
    await user.click(courseButtons[0]!);
    const courseFilesList = await screen.findByTestId("storage-course-files-202");
    const fileItems = within(courseFilesList).getAllByRole("listitem");
    expect(fileItems.map((item) => item.textContent)).toEqual([
      expect.stringContaining("Libro Completo.pdf"),
      expect.stringContaining("Guía Mediana.pdf"),
      expect.stringContaining("202-diagrama.png"),
    ]);

    // Delete individual file
    await user.click(
      within(courseFilesList).getByRole("button", { name: /borrar.*Libro Completo\.pdf/i }),
    );
    await waitFor(() => {
      expect(within(courseFilesList).queryByText("Libro Completo.pdf")).not.toBeInTheDocument();
    });
    expect(within(courseFilesList).getByText("Guía Mediana.pdf")).toBeInTheDocument();

    // Switch to "Todos los archivos" tab and verify global descending order
    await user.click(screen.getByRole("tab", { name: /todos los archivos/i }));
    const allFilesList = await screen.findByTestId("storage-all-files-list");
    const allFileItems = within(allFilesList).getAllByRole("listitem");
    const allFileTexts = allFileItems.map((item) => item.textContent ?? "");
    const idxGuia = allFileTexts.findIndex((text) => text.includes("Guía Mediana.pdf"));
    const idxResumen = allFileTexts.findIndex((text) => text.includes("Resumen Corto.pdf"));
    const idxDiagrama = allFileTexts.findIndex((text) => text.includes("202-diagrama.png"));
    expect(idxGuia).toBeGreaterThanOrEqual(0);
    expect(idxResumen).toBeGreaterThan(idxGuia);
    expect(idxDiagrama).toBeGreaterThan(idxResumen);
  });
});
