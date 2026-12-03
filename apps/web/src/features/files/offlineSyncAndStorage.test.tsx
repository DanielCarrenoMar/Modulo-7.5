import {
  fixtureCourses,
  fixtureFilesByCourse,
  fixtureFrontPagesByCourse,
  fixtureModulesByCourse,
} from "@modulo7/shared/fixtures";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import { getStorageUsageByCourse, getStoredFileBlob } from "../../lib/storage/db.ts";
import { downloadAndCacheFile } from "../../lib/sync/offlineSync.ts";
import {
  authenticateWithPat,
  blockAllCanvasNetworkRequests,
  clearIndexedDbDatabases,
  createDeferred,
  createMinimalPdfBytes,
  createMinimalPngBytes,
  getLinkOrButton,
  installQuotaExceededOnBlobWrites,
  setNavigatorOnline,
  setNetworkConnection,
  setStandaloneDisplayMode,
} from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

const OVERSIZED_FILE = {
  id: 8003,
  display_name: "Video Clase Grabada.pdf",
  filename: "video-clase-grabada.pdf",
  "content-type": "application/pdf",
  url: "https://modulo7.ucab.edu.ve/files/8003/download?download_frd=1",
  size: 14_500_000,
  updated_at: "2026-10-12T10:00:00Z",
};

const NON_FAVORITE_FILE = {
  id: 8901,
  display_name: "Material Semestre Pasado.pdf",
  filename: "material-pasado.pdf",
  "content-type": "application/pdf",
  url: "https://modulo7.ucab.edu.ve/files/8901/download?download_frd=1",
  size: 200_000,
  updated_at: "2026-04-01T10:00:00Z",
};

function installCourse101OversizedFixtureHandlers() {
  const baseModules = fixtureModulesByCourse[101] ?? [];
  const firstModule = baseModules[0];
  if (!firstModule) {
    throw Error("Expected fixture module 1001 for course 101");
  }

  mswServer.use(
    http.get("*/canvas/api/v1/courses/101/files", () =>
      HttpResponse.json([...(fixtureFilesByCourse[101] ?? []), OVERSIZED_FILE]),
    ),
    http.get("*/canvas/api/v1/courses/101/modules", () =>
      HttpResponse.json([
        {
          ...firstModule,
          items: [
            ...(firstModule.items ?? []),
            {
              id: 5008,
              module_id: firstModule.id,
              position: 6,
              title: OVERSIZED_FILE.display_name,
              type: "File",
              content_id: OVERSIZED_FILE.id,
              html_url: `https://modulo7.ucab.edu.ve/courses/101/files/${OVERSIZED_FILE.id}`,
            },
          ],
        },
      ]),
    ),
    http.get("*/canvas/api/v1/courses/99/files", () => HttpResponse.json([NON_FAVORITE_FILE])),
  );
}

async function openStorageSettings(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("link", { name: /ajustes/i }));
  await user.click(await screen.findByRole("link", { name: /almacenamiento local/i }));
}

async function openStorageUsage(user: ReturnType<typeof userEvent.setup>) {
  await openStorageSettings(user);
  await user.click(await screen.findByRole("link", { name: /uso de almacenamiento/i }));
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

describe("offline IndexedDB persistence, auto-download size limits, and storage manager", () => {
  it("persists synced course content in IndexedDB so dashboard, modules, pages, announcements, and assignments work offline", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);

    await openCourse101FirstModule(user);
    await user.click(getLinkOrButton(/Introducción a la unidad/i));
    await screen.findByText(/Bienvenidos a la/i);

    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: /volver/i }));
    await user.click(await screen.findByRole("tab", { name: /anuncios/i }));
    await screen.findByText("Cambio de horario laboratorio");

    await user.click(await screen.findByRole("tab", { name: /módulos/i }));
    const moduleToggle = await screen.findByRole("button", {
      name: /Unidad 1: Arquitectura y Requisitos/i,
    });
    if (moduleToggle.getAttribute("aria-expanded") !== "true") {
      await user.click(moduleToggle);
    }
    await user.click(getLinkOrButton(/Entrega 1: Documento de Requisitos/i));
    await screen.findByText(/17\.50\s*\/\s*20/);

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);

    expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
    expect(screen.getByText("Sistemas Distribuidos")).toBeInTheDocument();

    await openCourse101FirstModule(user);
    expect(await screen.findByText("Guía de Arquitectura Limpia.pdf")).toBeInTheDocument();

    await user.click(getLinkOrButton(/Introducción a la unidad/i));
    expect(await screen.findByText(/Bienvenidos a la/i)).toBeInTheDocument();

    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: /volver/i }));
    await user.click(await screen.findByRole("tab", { name: /anuncios/i }));
    expect(await screen.findByText("Cambio de horario laboratorio")).toBeInTheDocument();

    await user.click(await screen.findByRole("tab", { name: /módulos/i }));
    const offlineModuleToggle = await screen.findByRole("button", {
      name: /Unidad 1: Arquitectura y Requisitos/i,
    });
    if (offlineModuleToggle.getAttribute("aria-expanded") !== "true") {
      await user.click(offlineModuleToggle);
    }
    await user.click(getLinkOrButton(/Entrega 1: Documento de Requisitos/i));
    expect(await screen.findByText(/17\.50\s*\/\s*20/)).toBeInTheDocument();
  });

  it("auto-downloads favorite course files up to 10 MB by default while skipping oversized and non-favorite files", async () => {
    const user = userEvent.setup();
    installCourse101OversizedFixtureHandlers();

    const downloadCalls: Array<{ targetUrl: string; authorization: string | null }> = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        downloadCalls.push({
          targetUrl: parsed?.searchParams.get("url") ?? "",
          authorization: request.headers.get("Authorization"),
        });
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    await authenticateWithPat(user, "pat-sync-10mb");

    await waitFor(() => {
      const targets = downloadCalls.map((entry) => entry.targetUrl);
      expect(targets).toEqual(
        expect.arrayContaining([
          expect.stringContaining("/files/8001"),
          expect.stringContaining("/files/8002"),
          expect.stringContaining("/files/8101"),
        ]),
      );
    });

    const targets = downloadCalls.map((entry) => entry.targetUrl);
    expect(targets.some((url) => url.includes("/files/8003"))).toBe(false);
    expect(targets.some((url) => url.includes("/files/8901"))).toBe(false);
    expect(downloadCalls.every((entry) => entry.authorization === "Bearer pat-sync-10mb")).toBe(
      true,
    );
  });

  it("renders an explicit 'Descargar' button for files above the limit and caches them offline on click", async () => {
    const user = userEvent.setup();
    installCourse101OversizedFixtureHandlers();

    const downloadUrls: string[] = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        downloadUrls.push(parsed?.searchParams.get("url") ?? "");
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    const firstRender = await authenticateWithPat(user);
    await openCourse101FirstModule(user);

    const oversizedLabel = await screen.findByText("Video Clase Grabada.pdf");
    const oversizedRow = oversizedLabel.closest("li");
    expect(oversizedRow).not.toBeNull();

    const downloadButton = within(oversizedRow as HTMLElement).getByRole("button", {
      name: /descargar/i,
    });
    expect(downloadUrls.some((url) => url.includes("/files/8003"))).toBe(false);

    await user.click(downloadButton);

    await waitFor(() => {
      expect(downloadUrls.some((url) => url.includes("/files/8003"))).toBe(true);
    });

    await waitFor(() => {
      expect(
        within(oversizedRow as HTMLElement).queryByRole("button", { name: /^descargar$/i }),
      ).not.toBeInTheDocument();
    });

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);
    await screen.findByText("Ingeniería de Software II");
    await openCourse101FirstModule(user);

    const offlineOversizedLabel = await screen.findByText("Video Clase Grabada.pdf");
    const offlineRow = offlineOversizedLabel.closest("li");
    expect(offlineRow).not.toBeNull();
    expect(
      within(offlineRow as HTMLElement).queryByRole("button", { name: /^descargar$/i }),
    ).not.toBeInTheDocument();
  });

  it("persists configurable auto-download size limit in localStorage (10 MB default) and applies it on sync", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);

    await openStorageSettings(user);
    const limitControl = await screen.findByLabelText(
      /límite.*descarga|tamaño máximo.*descarga|descarga automática/i,
    );
    expect(Number((limitControl as HTMLInputElement).value)).toBe(10);

    await user.clear(limitControl);
    await user.type(limitControl, "1");
    expect(Number((limitControl as HTMLInputElement).value)).toBe(1);

    firstRender.unmount();

    const secondRender = render(<App />);
    await openStorageSettings(user);
    const persistedControl = await screen.findByLabelText(
      /límite.*descarga|tamaño máximo.*descarga|descarga automática/i,
    );
    expect(Number((persistedControl as HTMLInputElement).value)).toBe(1);

    secondRender.unmount();
    await clearIndexedDbDatabases();

    const downloadUrls: string[] = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        downloadUrls.push(parsed?.searchParams.get("url") ?? "");
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    render(<App />);
    await screen.findByText("Ingeniería de Software II");

    await waitFor(() => {
      expect(downloadUrls.some((url) => url.includes("/files/8002"))).toBe(true);
      expect(downloadUrls.some((url) => url.includes("/files/8101"))).toBe(true);
    });
    expect(downloadUrls.some((url) => url.includes("/files/8001"))).toBe(false);

    await openCourse101FirstModule(user);
    const guideRow = (await screen.findByText("Guía de Arquitectura Limpia.pdf")).closest("li");
    expect(guideRow).not.toBeNull();
    expect(
      within(guideRow as HTMLElement).getByRole("button", { name: /descargar/i }),
    ).toBeInTheDocument();
  });

  it("shows per-course storage usage in Settings and supports per-course and global download cleanup", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);

    await openStorageUsage(user);
    const storageSection = screen.getByRole("main");

    expect(
      await within(storageSection).findByText("Ingeniería de Software II"),
    ).toBeInTheDocument();
    expect(within(storageSection).getByText("Sistemas Distribuidos")).toBeInTheDocument();
    expect(
      within(storageSection).getAllByText(/\d+(?:[.,]\d+)?\s*(?:KB|MB)/i).length,
    ).toBeGreaterThan(0);

    const course101ClearButton = within(storageSection).getByRole("button", {
      name: /borrar.*Ingeniería de Software II|eliminar.*Ingeniería de Software II|limpiar.*Ingeniería de Software II/i,
    });
    await user.click(course101ClearButton);

    await waitFor(() => {
      expect(
        within(storageSection).queryByRole("button", {
          name: /borrar.*Ingeniería de Software II|eliminar.*Ingeniería de Software II|limpiar.*Ingeniería de Software II/i,
        }),
      ).not.toBeInTheDocument();
    });
    expect(within(storageSection).getByText("Sistemas Distribuidos")).toBeInTheDocument();

    const clearAllButton = within(storageSection).getByRole("button", {
      name: /borrar todas|limpiar todo|eliminar todas/i,
    });
    await user.click(clearAllButton);

    await waitFor(() => {
      expect(
        within(storageSection).getByText(/0\s*(?:B|KB|MB)|sin descargas/i),
      ).toBeInTheDocument();
    });

    firstRender.unmount();
    render(<App />);
    await openStorageUsage(user);
    expect(await screen.findByText(/0\s*(?:B|KB|MB)|sin descargas/i)).toBeInTheDocument();
  });

  it("handles QuotaExceededError gracefully during binary storage writes without crashing", async () => {
    const user = userEvent.setup();
    installCourse101OversizedFixtureHandlers();

    await authenticateWithPat(user);
    await openCourse101FirstModule(user);

    const oversizedRow = (await screen.findByText("Video Clase Grabada.pdf")).closest("li");
    expect(oversizedRow).not.toBeNull();

    const restoreQuota = installQuotaExceededOnBlobWrites();
    try {
      await user.click(
        within(oversizedRow as HTMLElement).getByRole("button", { name: /descargar/i }),
      );

      expect(
        await screen.findByText(/espacio insuficiente|cuota|almacenamiento lleno|liberar espacio/i),
      ).toBeInTheDocument();
      expect(screen.getByRole("navigation")).toBeInTheDocument();
    } finally {
      restoreQuota();
    }
  });

  it("auto-downloads course images, front page images, and people avatars and renders them offline from IndexedDB", async () => {
    const user = userEvent.setup();
    const frontPageBannerUrl = "https://modulo7.ucab.edu.ve/images/courses/101-banner.png";
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/front_page", () =>
        HttpResponse.json({
          ...fixtureFrontPagesByCourse[101],
          body: `<p><img src="https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg" alt="Portada Ingeniería de Software II" /></p><p><img src="${frontPageBannerUrl}" alt="Banner Semana 1" /></p><p>Contenido de inicio.</p>`,
        }),
      ),
    );

    const downloadCalls: Array<{ targetUrl: string; authorization: string | null }> = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        const targetUrl = parsed?.searchParams.get("url") ?? "";
        downloadCalls.push({
          targetUrl,
          authorization: request.headers.get("Authorization"),
        });
        const isImage = /\.(?:png|jpe?g|gif|webp)(?:$|\?)|\/images\//i.test(targetUrl);
        const bytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(bytes.slice().buffer, {
          headers: { "Content-Type": isImage ? "image/png" : "application/pdf" },
        });
      }),
    );

    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    let blobCounter = 0;
    URL.createObjectURL = () => {
      blobCounter += 1;
      return `blob:modulo7-cached-img-${blobCounter}`;
    };
    URL.revokeObjectURL = () => {};

    try {
      const firstRender = await authenticateWithPat(user, "pat-sync-images");

      await waitFor(() => {
        const targets = downloadCalls.map((entry) => entry.targetUrl);
        expect(targets).toEqual(
          expect.arrayContaining([
            "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg",
            frontPageBannerUrl,
            "https://modulo7.ucab.edu.ve/images/users/50001-avatar.png",
            "https://modulo7.ucab.edu.ve/images/users/40123-avatar.png",
          ]),
        );
      });

      // Shared URL (course cover + front page) should be deduplicated and downloaded only once.
      const coverDownloads = downloadCalls.filter(
        (entry) => entry.targetUrl === "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg",
      );
      expect(coverDownloads).toHaveLength(1);
      expect(downloadCalls.every((entry) => entry.authorization === "Bearer pat-sync-images")).toBe(
        true,
      );

      firstRender.unmount();
      setNavigatorOnline(false);
      blockAllCanvasNetworkRequests();

      render(<App />);

      const coursePhoto = await screen.findByRole("img", { name: "Ingeniería de Software II" });
      await waitFor(() => {
        expect(coursePhoto.getAttribute("src")).toMatch(/^blob:modulo7-cached-img-/);
      });
      expect(coursePhoto).toHaveAttribute(
        "data-original-src",
        "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg",
      );

      await user.click(getLinkOrButton(/Ingeniería de Software II/i));
      const frontPageBanner = await screen.findByRole("img", { name: "Banner Semana 1" });
      await waitFor(() => {
        expect(frontPageBanner.getAttribute("src")).toMatch(/^blob:modulo7-cached-img-/);
      });
      expect(frontPageBanner).toHaveAttribute("data-original-src", frontPageBannerUrl);

      await user.click(await screen.findByRole("tab", { name: /^personas$/i }));
      const teacherAvatar = await screen.findByRole("img", { name: "Prof. Carlos Méndez" });
      const studentAvatar = await screen.findByRole("img", { name: "Andrea Pérez" });
      await waitFor(() => {
        expect(teacherAvatar.getAttribute("src")).toMatch(/^blob:modulo7-cached-img-/);
        expect(studentAvatar.getAttribute("src")).toMatch(/^blob:modulo7-cached-img-/);
      });
      expect(teacherAvatar).toHaveAttribute(
        "data-original-src",
        "https://modulo7.ucab.edu.ve/images/users/50001-avatar.png",
      );
      expect(studentAvatar).toHaveAttribute(
        "data-original-src",
        "https://modulo7.ucab.edu.ve/images/users/40123-avatar.png",
      );
    } finally {
      URL.createObjectURL = originalCreateObjectUrl;
      URL.revokeObjectURL = originalRevokeObjectUrl;
    }
  });

  it("allows disabling offline sync in Settings, persists the preference, and skips background sync and auto-downloads", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user, "pat-disable-sync");

    await openStorageSettings(user);
    const syncSwitch = await screen.findByRole("switch", { name: /sincronización offline/i });
    expect(syncSwitch).toHaveAttribute("aria-checked", "true");

    await user.click(syncSwitch);
    expect(syncSwitch).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("button", { name: /sincronizar ahora/i })).toBeDisabled();
    expect(
      screen.queryByLabelText(/límite.*descarga|tamaño máximo.*descarga|descarga automática/i),
    ).not.toBeInTheDocument();

    firstRender.unmount();
    await clearIndexedDbDatabases();
    localStorage.removeItem("modulo7:last-synced-at");

    const downloadUrls: string[] = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        downloadUrls.push(parsed?.searchParams.get("url") ?? "");
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    render(<App />);
    expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
    expect(downloadUrls).toHaveLength(0);
    expect(localStorage.getItem("modulo7:last-synced-at")).toBeNull();

    await openStorageSettings(user);
    const persistedSwitch = await screen.findByRole("switch", {
      name: /sincronización offline/i,
    });
    expect(persistedSwitch).toHaveAttribute("aria-checked", "false");

    await user.click(persistedSwitch);
    expect(persistedSwitch).toHaveAttribute("aria-checked", "true");
    const syncNowButton = screen.getByRole("button", { name: /sincronizar ahora/i });
    expect(syncNowButton).toBeEnabled();

    await user.click(syncNowButton);
    await waitFor(() => {
      expect(downloadUrls.some((url) => url.includes("/files/8001"))).toBe(true);
    });
  });

  it("disables offline sync automatically when not running as an installed web app and enables it once opened as standalone", async () => {
    const user = userEvent.setup();
    setStandaloneDisplayMode(false);

    const downloadUrls: string[] = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        downloadUrls.push(parsed?.searchParams.get("url") ?? "");
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    const browserRender = await authenticateWithPat(user, "pat-browser-mode");
    expect(downloadUrls).toHaveLength(0);
    expect(localStorage.getItem("modulo7:last-synced-at")).toBeNull();

    await openStorageSettings(user);
    const browserSwitch = await screen.findByRole("switch", { name: /sincronización offline/i });
    expect(browserSwitch).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/no estás usando la web app instalada/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sincronizar ahora/i })).toBeDisabled();

    browserRender.unmount();
    await clearIndexedDbDatabases();
    setStandaloneDisplayMode(true);

    render(<App />);
    expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
    await waitFor(() => {
      expect(downloadUrls.some((url) => url.includes("/files/8001"))).toBe(true);
    });
  });

  it("renders cached Unsplash and rotated-URL course cover images offline instead of falling back to colors", async () => {
    const user = userEvent.setup();
    const unsplashCoverUrl =
      "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=800";
    const initialSignedCoverUrl =
      "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg?verifier=initial-sig";
    const rotatedSignedCoverUrl =
      "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg?verifier=rotated-sig";

    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () =>
        HttpResponse.json(
          fixtureCourses
            .filter((course) => course.is_favorite)
            .map((course) =>
              course.id === 101
                ? { ...course, image_download_url: initialSignedCoverUrl }
                : course.id === 102
                  ? { ...course, image_download_url: unsplashCoverUrl }
                  : course,
            ),
        ),
      ),
      http.get("*/canvas/api/v1/courses/101", () =>
        HttpResponse.json({
          ...fixtureCourses.find((course) => course.id === 101),
          image_download_url: rotatedSignedCoverUrl,
        }),
      ),
      http.get("*/canvas/api/v1/courses/102", () =>
        HttpResponse.json({
          ...fixtureCourses.find((course) => course.id === 102),
          image_download_url: unsplashCoverUrl,
        }),
      ),
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        const targetUrl = parsed?.searchParams.get("url") ?? "";
        const isImage = /unsplash\.com|\/images\/|\.(?:png|jpe?g)/i.test(targetUrl);
        const bytes = isImage ? createMinimalPngBytes() : createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(bytes.slice().buffer, {
          headers: { "Content-Type": isImage ? "image/png" : "application/pdf" },
        });
      }),
    );

    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    let blobCounter = 0;
    URL.createObjectURL = () => {
      blobCounter += 1;
      return `blob:modulo7-cover-${blobCounter}`;
    };
    URL.revokeObjectURL = () => {};

    try {
      const firstRender = await authenticateWithPat(user, "pat-offline-covers");

      await waitFor(() => {
        const cover101 = screen.getByRole("img", { name: "Ingeniería de Software II" });
        const cover102 = screen.getByRole("img", { name: "Sistemas Distribuidos" });
        expect(cover101.getAttribute("src")).toMatch(/^blob:modulo7-cover-/);
        expect(cover102.getAttribute("src")).toMatch(/^blob:modulo7-cover-/);
      });

      firstRender.unmount();
      setNavigatorOnline(false);
      blockAllCanvasNetworkRequests();

      render(<App />);

      const offlineCover101 = await screen.findByRole("img", { name: "Ingeniería de Software II" });
      const offlineCover102 = await screen.findByRole("img", { name: "Sistemas Distribuidos" });
      await waitFor(() => {
        expect(offlineCover101.getAttribute("src")).toMatch(/^blob:modulo7-cover-/);
        expect(offlineCover102.getAttribute("src")).toMatch(/^blob:modulo7-cover-/);
      });
    } finally {
      URL.createObjectURL = originalCreateObjectUrl;
      URL.revokeObjectURL = originalRevokeObjectUrl;
    }
  });

  it("does not duplicate 'Portada del curso' in storage when the cover URL rotates", async () => {
    const user = userEvent.setup();
    const initialSignedCoverUrl =
      "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg?verifier=initial-sig";
    const rotatedSignedCoverUrl =
      "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg?verifier=rotated-sig";

    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () =>
        HttpResponse.json(
          fixtureCourses
            .filter((course) => course.is_favorite)
            .map((course) =>
              course.id === 101 ? { ...course, image_download_url: initialSignedCoverUrl } : course,
            ),
        ),
      ),
      http.get("*/canvas/api/v1/courses/101", () =>
        HttpResponse.json({
          ...fixtureCourses.find((course) => course.id === 101),
          image_download_url: rotatedSignedCoverUrl,
        }),
      ),
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        const targetUrl = parsed?.searchParams.get("url") ?? "";
        const isImage = /\/images\/|\.(?:png|jpe?g)/i.test(targetUrl);
        const bytes = isImage ? createMinimalPngBytes() : createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(bytes.slice().buffer, {
          headers: { "Content-Type": isImage ? "image/png" : "application/pdf" },
        });
      }),
    );

    const firstRender = await authenticateWithPat(user, "pat-dedup-covers");
    await waitFor(async () => {
      const usage = await getStorageUsageByCourse();
      const course101 = usage.find((entry) => entry.courseId === 101);
      const coverEntries =
        course101?.files.filter((file) => file.name === "Portada del curso") ?? [];
      expect(coverEntries.some((entry) => entry.imageUrl === rotatedSignedCoverUrl)).toBe(true);
    });
    firstRender.unmount();

    const usage = await getStorageUsageByCourse();
    const course101 = usage.find((entry) => entry.courseId === 101);
    const coverEntries = course101?.files.filter((file) => file.name === "Portada del curso") ?? [];
    expect(coverEntries).toHaveLength(1);
    expect(coverEntries[0]?.imageUrl).toBe(rotatedSignedCoverUrl);
  });

  it("loads cached data immediately while online and updates the view only when background revalidation finds changes", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user, "pat-swr-online");
    firstRender.unmount();

    const deferredFavorites = createDeferred<Response>();
    let favoritesRequestCount = 0;
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () => {
        favoritesRequestCount += 1;
        return deferredFavorites.promise;
      }),
    );

    render(<App />);

    // Cached favorite courses should render immediately even while the server request is still pending.
    expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
    expect(screen.getByText("Sistemas Distribuidos")).toBeInTheDocument();

    await waitFor(() => {
      expect(favoritesRequestCount).toBeGreaterThanOrEqual(1);
    });

    // Resolve background revalidation with an updated course name.
    deferredFavorites.resolve(
      HttpResponse.json(
        fixtureCourses
          .filter((course) => course.is_favorite)
          .map((course) =>
            course.id === 101
              ? { ...course, name: "Ingeniería de Software II (Actualizado)" }
              : course,
          ),
      ),
    );

    expect(await screen.findByText("Ingeniería de Software II (Actualizado)")).toBeInTheDocument();
  });

  it("disables automatic sync on cellular data by default, allows manual sync, and persists opting in via Settings", async () => {
    const user = userEvent.setup();
    setNetworkConnection({ type: "cellular" });

    const downloadUrls: string[] = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        downloadUrls.push(parsed?.searchParams.get("url") ?? "");
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    const firstRender = await authenticateWithPat(user, "pat-cellular-default-off");
    expect(downloadUrls).toHaveLength(0);
    expect(localStorage.getItem("modulo7:last-synced-at")).toBeNull();

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /almacenamiento local/i }));
    const cellularSwitch = await screen.findByRole("switch", {
      name: /sincronización automática con datos móviles/i,
    });
    expect(cellularSwitch).toHaveAttribute("aria-checked", "false");
    expect(cellularSwitch).toBeEnabled();
    expect(
      screen.getByText(/pausada automáticamente porque estás usando datos móviles/i),
    ).toBeInTheDocument();

    // Turning off main offline sync disables the cellular switch too.
    const offlineSwitch = screen.getByRole("switch", { name: /^sincronización offline$/i });
    await user.click(offlineSwitch);
    expect(cellularSwitch).toBeDisabled();
    await user.click(offlineSwitch);
    expect(cellularSwitch).toBeEnabled();

    // Manual sync still works on cellular even when automatic cellular sync is off.
    const syncNowButton = screen.getByRole("button", { name: /sincronizar ahora/i });
    expect(syncNowButton).toBeEnabled();
    await user.click(syncNowButton);
    await waitFor(() => {
      expect(downloadUrls.some((url) => url.includes("/files/8001"))).toBe(true);
    });

    // Enable automatic cellular sync, clear storage, and verify it persists and auto-syncs on cellular.
    await user.click(cellularSwitch);
    expect(cellularSwitch).toHaveAttribute("aria-checked", "true");

    firstRender.unmount();
    await clearIndexedDbDatabases();
    localStorage.removeItem("modulo7:last-synced-at");
    downloadUrls.length = 0;

    render(<App />);
    expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
    await waitFor(() => {
      expect(downloadUrls.some((url) => url.includes("/files/8001"))).toBe(true);
    });

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /almacenamiento local/i }));
    const persistedCellularSwitch = await screen.findByRole("switch", {
      name: /sincronización automática con datos móviles/i,
    });
    expect(persistedCellularSwitch).toHaveAttribute("aria-checked", "true");
  });

  it("resumes automatic sync when switching from cellular to wifi with cellular sync disabled", async () => {
    const user = userEvent.setup();
    setNetworkConnection({ type: "cellular" });

    const downloadUrls: string[] = [];
    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        downloadUrls.push(parsed?.searchParams.get("url") ?? "");
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    const firstRender = await authenticateWithPat(user, "pat-cellular-to-wifi");
    expect(downloadUrls).toHaveLength(0);

    firstRender.unmount();
    await clearIndexedDbDatabases();
    setNetworkConnection({ type: "wifi" });

    render(<App />);
    expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
    await waitFor(() => {
      expect(downloadUrls.some((url) => url.includes("/files/8001"))).toBe(true);
    });
  });

  it("deduplicates concurrent downloads for the same fileId", async () => {
    const gate = createDeferred<void>();
    let downloadCalls = 0;
    const targetUrl = "https://modulo7.ucab.edu.ve/files/9001/download?download_frd=1";

    mswServer.use(
      http.get("*/canvas/download", async ({ request }) => {
        const parsed = URL.parse(request.url);
        if (parsed?.searchParams.get("url") === targetUrl) {
          downloadCalls += 1;
          await gate.promise;
        }
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    const file = {
      id: 9001,
      display_name: "Guía Concurrente.pdf",
      filename: "guia-concurrente.pdf",
      "content-type": "application/pdf",
      url: targetUrl,
      size: 1024,
      updated_at: "2026-10-12T10:00:00Z",
    };

    const firstPromise = downloadAndCacheFile("valid-pat-token", 101, file);
    const secondPromise = downloadAndCacheFile("valid-pat-token", 101, file);

    await waitFor(() => {
      expect(downloadCalls).toBe(1);
    });

    gate.resolve();
    const [firstResult, secondResult] = await Promise.all([firstPromise, secondPromise]);

    expect(firstResult.ok).toBe(true);
    expect(secondResult.ok).toBe(true);
    expect(downloadCalls).toBe(1);
    expect(await getStoredFileBlob(9001)).not.toBeNull();
  });

  it("downloads directly from signed inscloudgate.net URL without Authorization when worker returns direct handoff", async () => {
    const targetUrl = "https://modulo7.ucab.edu.ve/files/9002/download?download_frd=1";
    const directSignedUrl =
      "https://inst-fs-iad-prod.inscloudgate.net/files/46a17611/programa.pdf?token=signed-jwt";
    let directAuthHeader: string | null = "unexpected";

    mswServer.use(
      http.get("*/canvas/download", ({ request }) => {
        const parsed = URL.parse(request.url);
        if (parsed?.searchParams.get("url") === targetUrl) {
          return HttpResponse.json(
            { directUrl: directSignedUrl },
            {
              status: 200,
              headers: { "Content-Type": "application/vnd.modulo7.direct-download+json" },
            },
          );
        }
        return new HttpResponse(null, { status: 404 });
      }),
      http.get(directSignedUrl, ({ request }) => {
        directAuthHeader = request.headers.get("Authorization");
        const pdfBytes = createMinimalPdfBytes();
        return HttpResponse.arrayBuffer(pdfBytes.slice().buffer, {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );

    const result = await downloadAndCacheFile("valid-pat-token", 101, {
      id: 9002,
      display_name: "Programa.pdf",
      filename: "programa.pdf",
      "content-type": "application/pdf",
      url: targetUrl,
      size: 1024,
      updated_at: "2026-10-12T10:00:00Z",
    });

    expect(result.ok).toBe(true);
    expect(directAuthHeader).toBeNull();
    expect(await getStoredFileBlob(9002)).not.toBeNull();
  });
});
