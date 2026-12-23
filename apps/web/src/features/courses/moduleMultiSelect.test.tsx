import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveFileBlob } from "../../lib/sync/db.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";
import * as moduleSelectionUtils from "./moduleSelectionUtils.ts";
import { clearCachedPdfPageCountsForTests } from "./moduleSelectionUtils.ts";

describe("Module multi-selection mode (Google Drive style)", () => {
  beforeEach(() => {
    clearCachedPdfPageCountsForTests();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/:courseId/files", () =>
        HttpResponse.json([
          {
            id: 501,
            display_name: "Guia_1.pdf",
            filename: "guia_1.pdf",
            size: 1024 * 1024 * 2, // 2.00 MB
            "content-type": "application/pdf",
            url: "https://files.example.com/501.pdf",
          },
          {
            id: 502,
            display_name: "Notas.txt",
            filename: "notas.txt",
            size: 1024 * 1024 * 1.5, // 1.50 MB
            "content-type": "text/plain",
            url: "https://files.example.com/502.txt",
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/:courseId/modules", () =>
        HttpResponse.json([
          {
            id: 1,
            name: "Módulo 1: Introducción",
            position: 1,
            items: [
              { id: 101, title: "Guia_1.pdf", position: 1, type: "File", content_id: 501 },
              { id: 102, title: "Notas.txt", position: 2, type: "File", content_id: 502 },
              {
                id: 103,
                title: "Tarea 1: Arquitectura",
                position: 3,
                type: "Assignment",
                content_id: 901,
              },
            ],
          },
        ]),
      ),
    );
  });

  async function openCourseModules(user: ReturnType<typeof userEvent.setup>) {
    await authenticateWithPat(user);
    await user.click(screen.getByText("Ingeniería de Software II"));
    const modulesTab = await screen.findByRole("tab", { name: /módulos/i });
    await user.click(modulesTab);
    const moduleToggle = await screen.findByRole("button", { name: /módulo 1: introducción/i });
    if (moduleToggle.getAttribute("aria-expanded") !== "true") {
      await user.click(moduleToggle);
    }
    await screen.findByText("Guia_1.pdf");
  }

  it("activates selection mode via button, updates count/MB/pages totals, and cancels cleanly", async () => {
    const user = userEvent.setup();
    await openCourseModules(user);

    await user.click(await screen.findByRole("button", { name: /^seleccionar$/i }));

    const bar = await screen.findByTestId("module-selection-bar");
    expect(within(bar).getByText("0 seleccionados")).toBeInTheDocument();
    expect(within(bar).getByTestId("selection-total-mb")).toHaveTextContent("0.00 MB");
    expect(within(bar).getByTestId("selection-total-pages")).toHaveTextContent("—");

    const guiaCheckbox = screen.getByRole("checkbox", { name: /guia_1\.pdf/i });
    const notasCheckbox = screen.getByRole("checkbox", { name: /notas\.txt/i });

    // Uncached PDF and text file both show "—" for pages and never trigger auto-download
    expect(within(guiaCheckbox.closest("label")!).getByText("—")).toBeInTheDocument();
    expect(within(guiaCheckbox.closest("label")!).getByText("2.00 MB")).toBeInTheDocument();
    expect(within(notasCheckbox.closest("label")!).getByText("1.50 MB")).toBeInTheDocument();

    await user.click(guiaCheckbox);
    expect(within(bar).getByText("1 seleccionado")).toBeInTheDocument();
    expect(within(bar).getByTestId("selection-total-mb")).toHaveTextContent("2.00 MB");

    await user.click(notasCheckbox);
    expect(within(bar).getByText("2 seleccionados")).toBeInTheDocument();
    expect(within(bar).getByTestId("selection-total-mb")).toHaveTextContent("3.50 MB");
    expect(within(bar).getByTestId("selection-total-pages")).toHaveTextContent("—");

    await user.click(within(bar).getByRole("button", { name: /cancelar selección/i }));
    expect(screen.queryByTestId("module-selection-bar")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^seleccionar$/i })).toBeInTheDocument();
  });

  it("activates selection mode on long-press and selects the pressed file", async () => {
    const user = userEvent.setup();
    await openCourseModules(user);

    const guiaLink = screen.getByRole("link", { name: /guia_1\.pdf/i });
    const row = guiaLink.closest("li");
    expect(row).not.toBeNull();

    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(row!, { button: 0, clientX: 20, clientY: 20 });
      await vi.advanceTimersByTimeAsync(500);
    } finally {
      vi.useRealTimers();
    }

    const bar = await screen.findByTestId("module-selection-bar");
    expect(within(bar).getByText("1 seleccionado")).toBeInTheDocument();
    expect(within(bar).getByTestId("selection-total-mb")).toHaveTextContent("2.00 MB");
    expect(screen.getByRole("checkbox", { name: /guia_1\.pdf/i })).toBeChecked();
  });

  it("opens NotebookExportModal pre-populated with the selected files", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({ accessToken: "fake-google-token", expiresAt: Date.now() + 3600_000 }),
    );

    await openCourseModules(user);

    await user.click(await screen.findByRole("button", { name: /^seleccionar$/i }));
    await user.click(screen.getByRole("checkbox", { name: /guia_1\.pdf/i }));
    await user.click(screen.getByRole("checkbox", { name: /notas\.txt/i }));

    const bar = screen.getByTestId("module-selection-bar");
    await user.click(within(bar).getByRole("button", { name: /notebook/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("2/20")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: /guia_1\.pdf/i })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /notas\.txt/i })).toBeChecked();
  });

  it("opens ShareModuleFilesModal and sends selected files to an existing conversation", async () => {
    const user = userEvent.setup();
    let sentBody = "";

    mswServer.use(
      http.get("*/canvas/api/v1/conversations", () =>
        HttpResponse.json([
          {
            id: 77,
            subject: "Grupo de Estudio",
            workflow_state: "read",
            last_message: "Hola",
            last_message_at: new Date().toISOString(),
            participants: [{ id: 2, name: "Ana Pérez" }],
          },
        ]),
      ),
      http.post("*/canvas/api/v1/conversations/77/add_message", async ({ request }) => {
        const json = (await request.json()) as { body?: string };
        sentBody = json.body ?? "";
        return HttpResponse.json({ id: 77, workflow_state: "read" });
      }),
    );

    await openCourseModules(user);

    await user.click(await screen.findByRole("button", { name: /^seleccionar$/i }));
    await user.click(screen.getByRole("checkbox", { name: /guia_1\.pdf/i }));

    const bar = screen.getByTestId("module-selection-bar");
    await user.click(within(bar).getByRole("button", { name: /compartir/i }));

    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByPlaceholderText(/añade un comentario/i), "Para el parcial");
    await user.click(await within(dialog).findByRole("button", { name: /ana pérez/i }));

    await waitFor(() => {
      expect(sentBody).toContain("Guia_1.pdf (2.00 MB)");
      expect(sentBody).toContain("Para el parcial");
    });

    await waitFor(() => {
      expect(screen.queryByTestId("module-selection-bar")).not.toBeInTheDocument();
    });
  });

  it("scans each cached PDF page count only once when selecting multiple items", async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(moduleSelectionUtils, "getCachedPdfPageCount").mockResolvedValue(7);
    try {
      await openCourseModules(user);
      await saveFileBlob({
        fileId: 501,
        courseId: 101,
        blob: new Blob(["%PDF-1.4"], { type: "application/pdf" }),
        mimeType: "application/pdf",
        sizeBytes: 8,
        displayName: "Guia_1.pdf",
        filename: "guia_1.pdf",
        updatedAt: new Date().toISOString(),
      });

      await user.click(await screen.findByRole("button", { name: /^seleccionar$/i }));
      await user.click(screen.getByRole("checkbox", { name: /guia_1\.pdf/i }));
      await user.click(screen.getByRole("checkbox", { name: /notas\.txt/i }));

      const bar = screen.getByTestId("module-selection-bar");
      expect(within(bar).getByText("2 seleccionados")).toBeInTheDocument();
      expect(within(bar).getByTestId("selection-total-mb")).toHaveTextContent("3.50 MB");
      // Cached PDF query may resolve asynchronously; if scanned, it must never loop
      expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("exits selection mode automatically when the last selected item is deselected", async () => {
    const user = userEvent.setup();
    await openCourseModules(user);

    await user.click(await screen.findByRole("button", { name: /^seleccionar$/i }));
    const guiaCheckbox = screen.getByRole("checkbox", { name: /guia_1\.pdf/i });

    await user.click(guiaCheckbox);
    expect(screen.getByTestId("module-selection-bar")).toBeInTheDocument();

    await user.click(guiaCheckbox);
    expect(screen.queryByTestId("module-selection-bar")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^seleccionar$/i })).toBeInTheDocument();
  });

  it("ignores clicks on non-selectable module items like assignments while in selection mode", async () => {
    const user = userEvent.setup();
    await openCourseModules(user);

    await user.click(await screen.findByRole("button", { name: /^seleccionar$/i }));
    const assignmentText = screen.getByText("Tarea 1: Arquitectura");
    const assignmentItem = assignmentText.closest("li");
    expect(assignmentItem).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("link", { name: /tarea 1: arquitectura/i })).not.toBeInTheDocument();

    await user.click(assignmentText);
    expect(screen.getByTestId("module-selection-bar")).toBeInTheDocument();
    expect(screen.getByText("0 seleccionados")).toBeInTheDocument();
  });

  it("prevents native touch context menu before long-press completes while keeping mouse right-click enabled", async () => {
    const user = userEvent.setup();
    await openCourseModules(user);

    const guiaLink = screen.getByRole("link", { name: /guia_1\.pdf/i });
    const row = guiaLink.closest("li");
    expect(row).not.toBeNull();
    expect(row).toHaveClass("select-none");

    fireEvent.pointerDown(row!, { button: 0, pointerType: "touch", clientX: 20, clientY: 20 });
    const touchContextEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    guiaLink.dispatchEvent(touchContextEvent);
    expect(touchContextEvent.defaultPrevented).toBe(true);
    fireEvent.pointerUp(row!);

    fireEvent.pointerDown(row!, { button: 0, pointerType: "mouse", clientX: 20, clientY: 20 });
    const mouseContextEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    guiaLink.dispatchEvent(mouseContextEvent);
    expect(mouseContextEvent.defaultPrevented).toBe(false);
    fireEvent.pointerUp(row!);
  });
});
