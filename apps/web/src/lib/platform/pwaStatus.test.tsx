import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import {
  authenticateWithPat,
  blockAllCanvasNetworkRequests,
  createDeferred,
  getLinkOrButton,
  setNavigatorOnline,
} from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";
import {
  clearHeaderActivities,
  startHeaderActivity,
} from "../ui/headerActivity/headerActivityStore.ts";
import { downloadAndCacheFile } from "../sync/fileSync.ts";

describe("PWA connectivity indicator, download progress, and last-sync status", () => {
  afterEach(() => {
    clearHeaderActivities();
    setNavigatorOnline(true);
  });
  it("hides the header status bar when online and idle, and shows last-sync timestamp in Settings", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(getLinkOrButton(/ajustes/i));
    const localStorageLink = await screen.findByRole("link", { name: /almacenamiento local/i });
    expect(within(localStorageLink).getByText(/\d{1,2}\/\d{1,2}\/\d{2,4}/)).toBeInTheDocument();
    expect(within(localStorageLink).queryByText(/última sincronización/i)).not.toBeInTheDocument();

    const header = screen.getByRole("banner");
    expect(
      within(header).queryByText(/en línea|sin conexión|descargando/i),
    ).not.toBeInTheDocument();
    expect(within(header).queryByText(/última sincronización/i)).not.toBeInTheDocument();
  });

  it("shows the offline header bar only while offline and hides it again when back online", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(getLinkOrButton(/Ingeniería de Software II/i));
    await screen.findByRole("tab", { name: /^inicio$/i });

    const header = screen.getByRole("banner");
    expect(within(header).queryByText(/en línea|sin conexión/i)).not.toBeInTheDocument();

    setNavigatorOnline(false);

    const offlineLabel = await within(header).findByText(/sin conexión/i);
    expect(offlineLabel).toBeInTheDocument();
    const heading = within(header).getByRole("heading", { level: 1 });
    expect(heading.parentElement).toContainElement(offlineLabel);
    expect(screen.getByRole("tab", { name: /^inicio$/i })).toBeInTheDocument();

    setNavigatorOnline(true);

    await waitFor(() => {
      expect(within(header).queryByText(/sin conexión/i)).not.toBeInTheDocument();
    });
    expect(within(header).queryByText(/en línea/i)).not.toBeInTheDocument();
  });

  it("persists the last-sync timestamp in Settings and the offline header across reload when relaunched offline", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await user.click(getLinkOrButton(/ajustes/i));
    const firstLocalStorageLink = await screen.findByRole("link", {
      name: /almacenamiento local/i,
    });
    expect(
      within(firstLocalStorageLink).getByText(/\d{1,2}\/\d{1,2}\/\d{2,4}/),
    ).toBeInTheDocument();

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);

    const header = screen.getByRole("banner");
    expect(await within(header).findByText(/sin conexión/i)).toBeInTheDocument();
    expect(within(header).getByText(/última sincronización:/i)).toBeInTheDocument();

    await user.click(getLinkOrButton(/ajustes/i));
    const secondLocalStorageLink = await screen.findByRole("link", {
      name: /almacenamiento local/i,
    });
    expect(
      within(secondLocalStorageLink).getByText(/\d{1,2}\/\d{1,2}\/\d{2,4}/),
    ).toBeInTheDocument();
    expect(
      within(secondLocalStorageLink).queryByText(/última sincronización/i),
    ).not.toBeInTheDocument();
    expect(await screen.findAllByText(/última sincronización:/i)).toHaveLength(1);
  });

  it("shows 'Descargando', the file name, and a progress bar in the header while downloading", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    const secondChunkGate = createDeferred<void>();
    const finishStreamGate = createDeferred<void>();

    mswServer.use(
      http.get("*/canvas/download", () => {
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(new Uint8Array(50));
            await secondChunkGate.promise;
            controller.enqueue(new Uint8Array(50));
            await finishStreamGate.promise;
            controller.close();
          },
        });
        return new HttpResponse(stream, {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Length": "100",
          },
        });
      }),
    );

    const downloadPromise = downloadAndCacheFile("valid-pat-token", 101, {
      id: 9999,
      display_name: "Guia_Arquitectura.pdf",
      filename: "Guia_Arquitectura.pdf",
      url: "https://modulo7.ucab.edu.ve/files/9999/download",
      size: 100,
      "content-type": "application/pdf",
      updated_at: "2026-04-01T12:00:00Z",
    });

    const header = screen.getByRole("banner");
    const downloadLabel = await within(header).findByText(/^Descargando\.\.\.$/);
    expect(downloadLabel).toBeInTheDocument();
    const fileLabel = within(header).getByText("Guia_Arquitectura.pdf");
    expect(fileLabel).toBeInTheDocument();
    const heading = within(header).getByRole("heading", { level: 1 });
    expect(heading.parentElement).toContainElement(downloadLabel);
    expect(heading.parentElement).toContainElement(fileLabel);

    const progressBar = within(header).getByRole("progressbar");
    await waitFor(() => {
      expect(progressBar).toHaveValue(50);
    });

    secondChunkGate.resolve();
    await waitFor(() => {
      expect(progressBar).toHaveValue(100);
    });

    finishStreamGate.resolve();
    const result = await downloadPromise;
    expect(result.ok).toBe(true);

    await waitFor(() => {
      expect(within(header).queryByText(/^Descargando\.\.\.$/)).not.toBeInTheDocument();
    });
    expect(within(header).queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("renders generic header activities with ellipsis, priority ordering, and keeps sync running across navigation", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    const header = screen.getByRole("banner");
    const low = startHeaderActivity({
      title: "Sincronizando eventos",
      priority: 5,
    });
    expect(await within(header).findByText("Sincronizando eventos...")).toBeInTheDocument();
    expect(within(header).getByRole("progressbar")).toBeInTheDocument();

    const high = startHeaderActivity({
      title: "Subiendo a Drive",
      detail: "Plan.pdf",
      percent: 40,
      priority: 25,
    });
    expect(await within(header).findByText("Subiendo a Drive...")).toBeInTheDocument();
    expect(within(header).getByText("Plan.pdf")).toBeInTheDocument();
    expect(within(header).getByRole("progressbar")).toHaveValue(40);

    high.finish();
    expect(await within(header).findByText("Sincronizando eventos...")).toBeInTheDocument();

    low.finish();
    await waitFor(() => {
      expect(within(header).queryByText(/sincronizando/i)).not.toBeInTheDocument();
    });

    const coursesGate = createDeferred<void>();
    mswServer.use(
      http.get("*/canvas/api/v1/courses", async () => {
        await coursesGate.promise;
        return HttpResponse.json([]);
      }),
    );

    await user.click(getLinkOrButton(/ajustes/i));
    await user.click(await screen.findByRole("link", { name: /almacenamiento local/i }));
    await user.click(await screen.findByRole("button", { name: /sincronizar ahora/i }));

    const storageHeader = screen.getByRole("banner");
    expect(
      await within(storageHeader).findByText("Sincronizando archivos..."),
    ).toBeInTheDocument();

    await user.click(
      within(screen.getByRole("navigation", { name: /navegación principal/i })).getByRole("link", {
        name: /inicio|materias/i,
      }),
    );

    const homeHeader = screen.getByRole("banner");
    expect(
      await within(homeHeader).findByText("Sincronizando archivos..."),
    ).toBeInTheDocument();
    expect(within(homeHeader).getByRole("progressbar")).toBeInTheDocument();

    coursesGate.resolve();
    await waitFor(() => {
      expect(
        within(homeHeader).queryByText("Sincronizando archivos..."),
      ).not.toBeInTheDocument();
    });
  });

  it("loads IndexedDB-cached course modules after disconnecting WiFi without reopening the app", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(getLinkOrButton(/ajustes/i));
    await user.click(await screen.findByRole("link", { name: /almacenamiento local/i }));
    await user.click(await screen.findByRole("button", { name: /sincronizar ahora/i }));
    await user.click(
      within(screen.getByRole("navigation", { name: /navegación principal/i })).getByRole("link", {
        name: /inicio|materias/i,
      }),
    );

    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    await user.click(getLinkOrButton(/Ingeniería de Software II/i));
    await user.click(await screen.findByRole("tab", { name: /^módulos$/i }));

    expect(await screen.findByText("Unidad 1: Arquitectura y Requisitos")).toBeInTheDocument();
  });

  it("aborts hung in-flight requests on offline transition so reconnecting loads without restarting", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    const hungRequestGate = createDeferred<void>();
    let modulesRequestCount = 0;
    let abortedCount = 0;

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/modules", async ({ request }) => {
        modulesRequestCount += 1;
        await new Promise<void>((resolve) => {
          if (request.signal.aborted) {
            abortedCount += 1;
            resolve();
            return;
          }
          request.signal.addEventListener(
            "abort",
            () => {
              abortedCount += 1;
              resolve();
            },
            { once: true },
          );
          void hungRequestGate.promise.then(resolve);
        });
        return HttpResponse.json({ message: "aborted" }, { status: 500 });
      }),
    );

    await user.click(getLinkOrButton(/Ingeniería de Software II/i));
    await user.click(await screen.findByRole("tab", { name: /^módulos$/i }));

    await waitFor(() => {
      expect(modulesRequestCount).toBeGreaterThanOrEqual(1);
    });

    setNavigatorOnline(false);
    await waitFor(() => {
      expect(abortedCount).toBeGreaterThanOrEqual(1);
    });
    mswServer.resetHandlers();
    setNavigatorOnline(true);

    expect(await screen.findByText("Unidad 1: Arquitectura y Requisitos")).toBeInTheDocument();
    hungRequestGate.resolve();
  });
});
