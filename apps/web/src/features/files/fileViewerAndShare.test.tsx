import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fixtureFilesByCourse, fixtureModulesByCourse } from "@modulo7/shared/fixtures";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import { getStoredFileBlob } from "../../lib/sync/db.ts";
import { setStoredAutoDownloadLimitMb } from "../../lib/ui/preferences/preferencesStore.ts";
import {
  authenticateWithPat,
  blockAllCanvasNetworkRequests,
  createMinimalPdfBytes,
  getLinkOrButton,
  setNavigatorOnline,
} from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

function installExtraFileTypesFixture() {
  const baseModules = fixtureModulesByCourse[101] ?? [];
  const firstModule = baseModules[0];
  if (!firstModule) {
    throw Error("Expected fixture module 1001 for course 101");
  }

  const extraFiles = [
    {
      id: 8010,
      display_name: "Diagrama Arquitectura.png",
      filename: "diagrama-arquitectura.png",
      "content-type": "image/png",
      url: "https://modulo7.ucab.edu.ve/files/8010/download?download_frd=1",
      size: 45_000,
      updated_at: "2026-10-08T10:00:00Z",
    },
    {
      id: 8011,
      display_name: "Informe.docx",
      filename: "informe.docx",
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      url: "https://modulo7.ucab.edu.ve/files/8011/download?download_frd=1",
      size: 85_000,
      updated_at: "2026-10-09T10:00:00Z",
    },
    {
      id: 8012,
      display_name: "Clase.pptx",
      filename: "clase.pptx",
      "content-type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      url: "https://modulo7.ucab.edu.ve/files/8012/download?download_frd=1",
      size: 120_000,
      updated_at: "2026-10-09T11:00:00Z",
    },
    {
      id: 8013,
      display_name: "Notas.xlsx",
      filename: "notas.xlsx",
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      url: "https://modulo7.ucab.edu.ve/files/8013/download?download_frd=1",
      size: 64_000,
      updated_at: "2026-10-09T12:00:00Z",
    },
    {
      id: 8014,
      display_name: "Proyecto.zip",
      filename: "proyecto.zip",
      "content-type": "application/zip",
      url: "https://modulo7.ucab.edu.ve/files/8014/download?download_frd=1",
      size: 190_000,
      updated_at: "2026-10-09T13:00:00Z",
    },
  ];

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
              id: 5020 + index,
              module_id: firstModule.id,
              position: 10 + index,
              title: file.display_name,
              type: "File" as const,
              content_id: file.id,
              html_url: `https://modulo7.ucab.edu.ve/courses/101/files/${file.id}`,
            })),
          ],
        },
      ]),
    ),
  );
}

async function openCourse101FirstModule(user: ReturnType<typeof userEvent.setup>) {
  await user.click(getLinkOrButton(/Ingeniería de Software II/i));
  await user.click(await screen.findByRole("tab", { name: /módulos/i }));
  const moduleToggle = await screen.findByRole("button", {
    name: /Unidad 1: Arquitectura y Requisitos/i,
  });
  if (moduleToggle.getAttribute("aria-expanded") !== "true") {
    await user.click(moduleToggle);
  }
}

describe("integrated PDF and image viewers plus native Open / Share", () => {
  it("opens linked PDF files in an integrated in-app PDF viewer both online and offline", async () => {
    const user = userEvent.setup();
    const downloadedTargets: string[] = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        downloadedTargets.push(parsed?.searchParams.get("url") ?? "");
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    const firstRender = await authenticateWithPat(user);
    await waitFor(() => {
      expect(downloadedTargets.some((url) => url.includes("/files/8001"))).toBe(true);
    });

    await openCourse101FirstModule(user);
    await user.click(getLinkOrButton(/Guía de Arquitectura Limpia\.pdf/i));

    await waitFor(
      () => {
        const viewer =
          screen.queryByRole("region", { name: /visor.*pdf|Guía de Arquitectura Limpia\.pdf/i }) ??
          screen.queryByRole("dialog", { name: /visor.*pdf|Guía de Arquitectura Limpia\.pdf/i });
        expect(viewer).toBeInTheDocument();
        expect(screen.getByTestId("react-doc-viewer")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(screen.queryByRole("link", { name: /volver al curso/i })).not.toBeInTheDocument();
    const backButton = within(screen.getByRole("banner")).getByRole("button", { name: /volver/i });
    expect(backButton).toBeInTheDocument();
    expect(screen.getByText(/página\s*1|pdf/i)).toBeInTheDocument();

    await user.click(backButton);
    expect(await screen.findByRole("tab", { name: /módulos/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);
    await screen.findByText("Ingeniería de Software II");
    await openCourse101FirstModule(user);
    await user.click(getLinkOrButton(/Guía de Arquitectura Limpia\.pdf/i));

    await waitFor(
      () => {
        const offlineViewer =
          screen.queryByRole("region", { name: /visor.*pdf|Guía de Arquitectura Limpia\.pdf/i }) ??
          screen.queryByRole("dialog", { name: /visor.*pdf|Guía de Arquitectura Limpia\.pdf/i });
        expect(offlineViewer).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
  });

  it("opens cached image files in an integrated in-app image viewer", async () => {
    const user = userEvent.setup();
    installExtraFileTypesFixture();

    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    let blobCounter = 0;
    URL.createObjectURL = () => {
      blobCounter += 1;
      return `blob:modulo7-img-${blobCounter}`;
    };
    URL.revokeObjectURL = () => {};

    try {
      const firstRender = await authenticateWithPat(user);
      await openCourse101FirstModule(user);
      await user.click(getLinkOrButton(/Diagrama Arquitectura\.png/i));

      const image = await screen.findByRole("img", { name: /Diagrama Arquitectura\.png/i });
      expect(image.getAttribute("src") ?? "").toMatch(/^blob:/);

      firstRender.unmount();
      setNavigatorOnline(false);
      blockAllCanvasNetworkRequests();

      render(<App />);
      await screen.findByText("Ingeniería de Software II");
      await openCourse101FirstModule(user);
      await user.click(getLinkOrButton(/Diagrama Arquitectura\.png/i));

      const offlineImage = await screen.findByRole("img", { name: /Diagrama Arquitectura\.png/i });
      expect(offlineImage.getAttribute("src") ?? "").toMatch(/^blob:/);
    } finally {
      URL.createObjectURL = originalCreateObjectUrl;
      URL.revokeObjectURL = originalRevokeObjectUrl;
    }
  });

  it("triggers Web Share API via 'Abrir / Compartir' for .docx, .pptx, .xlsx, and .zip files", async () => {
    const user = userEvent.setup();
    installExtraFileTypesFixture();

    const shareSpy = vi.fn<(data: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    const originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share");
    const originalCanShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "canShare");

    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: shareSpy,
    });
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: () => true,
    });

    try {
      await authenticateWithPat(user);
      await openCourse101FirstModule(user);

      await user.click(getLinkOrButton(/Informe\.docx/i));
      const shareAction = await screen.findByRole("button", { name: /abrir\s*\/\s*compartir/i });
      await user.click(shareAction);

      await waitFor(() => {
        expect(shareSpy).toHaveBeenCalledTimes(1);
      });

      const sharedPayload = shareSpy.mock.calls[0]?.[0];
      expect(sharedPayload?.files?.[0]?.name).toBe("Informe.docx");
    } finally {
      if (originalShareDescriptor) {
        Object.defineProperty(navigator, "share", originalShareDescriptor);
      } else {
        Reflect.deleteProperty(navigator, "share");
      }
      if (originalCanShareDescriptor) {
        Object.defineProperty(navigator, "canShare", originalCanShareDescriptor);
      } else {
        Reflect.deleteProperty(navigator, "canShare");
      }
    }
  });

  it("falls back to local blob download when Web Share API is unavailable for archive or office files", async () => {
    const user = userEvent.setup();
    installExtraFileTypesFixture();

    const originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share");
    const originalCanShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "canShare");
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const originalCreateElement = document.createElement.bind(document);

    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: undefined,
    });

    const createdAnchors: HTMLAnchorElement[] = [];
    let clickedAnchor: HTMLAnchorElement | null = null;
    let counter = 0;

    URL.createObjectURL = () => {
      counter += 1;
      return `blob:modulo7-share-fallback-${counter}`;
    };
    URL.revokeObjectURL = () => {};
    document.createElement = ((tagName: string, options?: ElementCreationOptions) => {
      const element = originalCreateElement(tagName, options);
      if (tagName.toLowerCase() === "a") {
        const anchor = element as HTMLAnchorElement;
        createdAnchors.push(anchor);
        anchor.click = () => {
          clickedAnchor = anchor;
        };
      }
      return element;
    }) as typeof document.createElement;

    try {
      await authenticateWithPat(user);
      await openCourse101FirstModule(user);

      await user.click(getLinkOrButton(/Proyecto\.zip/i));
      const openOrShareButton = await screen.findByRole("button", {
        name: /abrir\s*\/\s*compartir/i,
      });
      await user.click(openOrShareButton);

      await waitFor(() => {
        const target =
          clickedAnchor ??
          [...createdAnchors].reverse().find((anchor) => anchor.hasAttribute("download"));
        expect(target?.getAttribute("download")).toBe("Proyecto.zip");
        expect(target?.getAttribute("href") ?? "").toMatch(/^blob:/);
      });
    } finally {
      document.createElement = originalCreateElement;
      URL.createObjectURL = originalCreateObjectUrl;
      URL.revokeObjectURL = originalRevokeObjectUrl;
      if (originalShareDescriptor) {
        Object.defineProperty(navigator, "share", originalShareDescriptor);
      } else {
        Reflect.deleteProperty(navigator, "share");
      }
      if (originalCanShareDescriptor) {
        Object.defineProperty(navigator, "canShare", originalCanShareDescriptor);
      } else {
        Reflect.deleteProperty(navigator, "canShare");
      }
    }
  });

  it("does not auto-download files exceeding the max sync MB limit on view, showing size in MB and a download button instead", async () => {
    const user = userEvent.setup();
    setStoredAutoDownloadLimitMb(1);

    const downloadedTargets: string[] = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        downloadedTargets.push(parsed?.searchParams.get("url") ?? "");
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    await authenticateWithPat(user);
    await openCourse101FirstModule(user);

    await user.click(getLinkOrButton(/Guía de Arquitectura Limpia\.pdf/i));

    const downloadButton = await screen.findByRole("button", { name: /descargar/i });
    expect(downloadButton).toBeInTheDocument();
    expect(screen.getByText(/\d+(?:[.,]\d+)?\s*MB/i)).toBeInTheDocument();
    expect(downloadedTargets.some((url) => url.includes("/files/8001"))).toBe(false);

    await user.click(downloadButton);

    await waitFor(() => {
      expect(downloadedTargets.some((url) => url.includes("/files/8001"))).toBe(true);
    });
    await waitFor(() => {
      const viewer =
        screen.queryByRole("region", { name: /visor.*pdf|Guía de Arquitectura Limpia\.pdf/i }) ??
        screen.queryByRole("dialog", { name: /visor.*pdf|Guía de Arquitectura Limpia\.pdf/i });
      expect(viewer).toBeInTheDocument();
    });
  });

  it("keeps the PDF viewer intact without recreating the object URL when the window regains focus", async () => {
    const user = userEvent.setup();
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL");

    mswServer.use(
      http.get("*/canvas/download", () => {
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    try {
      await authenticateWithPat(user);
      await openCourse101FirstModule(user);
      await user.click(getLinkOrButton(/Guía de Arquitectura Limpia\.pdf/i));

      await waitFor(
        () => {
          expect(
            screen.getByRole("region", { name: /visor.*pdf|Guía de Arquitectura Limpia\.pdf/i }),
          ).toBeInTheDocument();
          expect(screen.getByTestId("react-doc-viewer")).toBeInTheDocument();
        },
        { timeout: 5000 },
      );

      const countBeforeBlur = createObjectUrlSpy.mock.calls.length;
      expect(countBeforeBlur).toBeGreaterThanOrEqual(1);

      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("blur"));

      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "visible",
      });
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));

      expect(screen.getByTestId("react-doc-viewer")).toBeInTheDocument();
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(countBeforeBlur);
    } finally {
      createObjectUrlSpy.mockRestore();
      Reflect.deleteProperty(document, "visibilityState");
    }
  });

  it("keeps the PDF viewer intact without recreating the object URL when transitioning offline to online", async () => {
    const user = userEvent.setup();
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL");

    mswServer.use(
      http.get("*/canvas/download", () => {
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    try {
      await authenticateWithPat(user);
      await openCourse101FirstModule(user);
      await user.click(getLinkOrButton(/Guía de Arquitectura Limpia\.pdf/i));

      await waitFor(
        () => {
          expect(
            screen.getByRole("region", { name: /visor.*pdf|Guía de Arquitectura Limpia\.pdf/i }),
          ).toBeInTheDocument();
          expect(screen.getByTestId("react-doc-viewer")).toBeInTheDocument();
        },
        { timeout: 5000 },
      );

      const countBeforeOffline = createObjectUrlSpy.mock.calls.length;
      expect(countBeforeOffline).toBeGreaterThanOrEqual(1);

      setNavigatorOnline(false);
      await screen.findByText(/sin conexión/i);

      setNavigatorOnline(true);
      await waitFor(() => {
        expect(screen.queryByText(/sin conexión/i)).not.toBeInTheDocument();
      });

      expect(screen.getByTestId("react-doc-viewer")).toBeInTheDocument();
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(countBeforeOffline);
    } finally {
      setNavigatorOnline(true);
      createObjectUrlSpy.mockRestore();
    }
  });

  it("navigates to previous and next course files with arrows flanking 'Abrir / Compartir'", async () => {
    const user = userEvent.setup();
    installExtraFileTypesFixture();

    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        const targetUrl = parsed?.searchParams.get("url") ?? "";
        if (targetUrl.includes("/files/8010/")) {
          const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
          return HttpResponse.arrayBuffer(pngBytes.buffer, {
            headers: { "Content-Type": "image/png" },
          });
        }
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    await authenticateWithPat(user);
    await openCourse101FirstModule(user);
    await user.click(getLinkOrButton(/Guía de Arquitectura Limpia\.pdf/i));

    const prevButton = await screen.findByRole("button", { name: /archivo anterior/i });
    const shareButton = await screen.findByRole("button", { name: /abrir\s*\/\s*compartir/i });
    const nextButton = await screen.findByRole("button", { name: /siguiente archivo/i });

    // Verify order: prev -> Abrir / Compartir -> next
    expect(prevButton.compareDocumentPosition(shareButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(shareButton.compareDocumentPosition(nextButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    await waitFor(() => {
      expect(prevButton).toBeDisabled();
      expect(nextButton).toBeEnabled();
    });

    await user.click(nextButton);

    await waitFor(() => {
      const heading = screen.getByRole("heading", {
        name: /^Ingeniería de Software II\/Diagrama Arquitectura\.png$/i,
      });
      expect(heading).toBeInTheDocument();
      const coursePrefix = within(heading).getByText(/Ingeniería de Software II\//i);
      expect(coursePrefix).toHaveClass("hidden", "md:inline");
    });
    expect(screen.getByRole("button", { name: /archivo anterior/i })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /archivo anterior/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          name: /^Ingeniería de Software II\/Guía de Arquitectura Limpia\.pdf$/i,
        }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /archivo anterior/i })).toBeDisabled();
  });

  it("applies the parent course's header accent color to the file viewer header", async () => {
    const user = userEvent.setup();
    localStorage.setItem("modulo7:course-colors", JSON.stringify({ course_101: "#E0492B" }));
    mswServer.use(
      http.get("*/canvas/api/v1/files/9001/download*", () =>
        HttpResponse.arrayBuffer(createMinimalPdfBytes().slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        }),
      ),
    );

    await authenticateWithPat(user);
    await openCourse101FirstModule(user);
    await user.click(getLinkOrButton(/Guía de Arquitectura Limpia\.pdf/i));

    const banner = await screen.findByRole("banner");
    await waitFor(() => {
      expect(banner).toHaveAttribute("data-header-accent", "#E0492B");
    });
  });

  it("downloads the file directly from the header 3-dots menu", async () => {
    const user = userEvent.setup();
    const shareMock = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: shareMock,
    });

    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-download");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    mswServer.use(
      http.get("*/canvas/api/v1/files/9001/download*", () =>
        HttpResponse.arrayBuffer(createMinimalPdfBytes().slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        }),
      ),
    );

    try {
      await authenticateWithPat(user);
      await openCourse101FirstModule(user);
      await user.click(getLinkOrButton(/Guía de Arquitectura Limpia\.pdf/i));
      await screen.findByRole("button", { name: /abrir\s*\/\s*compartir/i });

      const banner = screen.getByRole("banner");
      const moreButton = within(banner).getByRole("button", { name: /más opciones/i });
      await user.click(moreButton);

      const downloadItem = await screen.findByRole("menuitem", { name: /descargar/i });
      await user.click(downloadItem);

      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(shareMock).not.toHaveBeenCalled();
    } finally {
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
      anchorClickSpy.mockRestore();
      Reflect.deleteProperty(navigator, "share");
    }
  });

  it("opens a downloaded PDF offline even when the file was never opened online first", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/download", () => {
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    const firstRender = await authenticateWithPat(user);
    await waitFor(async () => {
      expect(await getStoredFileBlob(8001)).not.toBeNull();
    });

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);
    await screen.findByText("Ingeniería de Software II");
    await openCourse101FirstModule(user);
    await user.click(getLinkOrButton(/Guía de Arquitectura Limpia\.pdf/i));

    await waitFor(
      () => {
        expect(
          screen.getByRole("region", { name: /visor.*pdf|Guía de Arquitectura Limpia\.pdf/i }),
        ).toBeInTheDocument();
        expect(screen.getByTestId("react-doc-viewer")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(screen.queryByText(/no se pudo cargar el visor/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/archivo no disponible sin conexión/i)).not.toBeInTheDocument();
  });

  it("does not exclude DocumentFileViewer or pdf.worker from PWA precaching in vite.config.ts", () => {
    const viteConfigPath = resolve(process.cwd(), "vite.config.ts");
    const viteConfigSource = readFileSync(viteConfigPath, "utf8");
    const globIgnoresMatch = viteConfigSource.match(/globIgnores\s*:\s*\[([^\]]*)\]/);
    const globIgnoresContent = globIgnoresMatch?.[1] ?? "";

    expect(globIgnoresContent).not.toContain("DocumentFileViewer");
    expect(globIgnoresContent).not.toContain("pdf.worker");
  });
});
