import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

function installMockCanvasPngExport() {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  const originalToBlob = HTMLCanvasElement.prototype.toBlob;
  const originalCreateObjectUrl = URL.createObjectURL;
  const originalRevokeObjectUrl = URL.revokeObjectURL;
  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

  const fakeGradient = { addColorStop: () => {} };
  const fakeContext = {
    createLinearGradient: () => fakeGradient,
    createRadialGradient: () => fakeGradient,
    fillRect: () => {},
    beginPath: () => {},
    arc: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    closePath: () => {},
    fill: () => {},
    stroke: () => {},
    fillText: () => {},
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
  };

  HTMLCanvasElement.prototype.getContext = vi.fn<() => CanvasRenderingContext2D>(
    () => fakeContext as unknown as CanvasRenderingContext2D,
  ) as unknown as typeof HTMLCanvasElement.prototype.getContext;

  HTMLCanvasElement.prototype.toBlob = vi.fn<(callback: BlobCallback) => void>(
    (callback: BlobCallback) => {
      callback(Reflect.construct(Blob, [["png-bytes"], { type: "image/png" }]) as Blob);
    },
  );

  URL.createObjectURL = vi.fn<() => string>(() => "blob:wrapped-card-png");
  URL.revokeObjectURL = vi.fn<() => void>();

  return {
    clickSpy,
    restore() {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
      HTMLCanvasElement.prototype.toBlob = originalToBlob;
      URL.createObjectURL = originalCreateObjectUrl;
      URL.revokeObjectURL = originalRevokeObjectUrl;
      clickSpy.mockRestore();
    },
  };
}

describe("Wrapped feature from Settings > Extras", () => {
  it("opens fullscreen Wrapped from Settings Extras button, shows interstitial messages, toggles music & pause, and downloads PNG", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2027-01-15T18:00:00Z"));
    const canvasExportMock = installMockCanvasPngExport();

    try {
      const user = userEvent.setup();
      await authenticateWithPat(user);

      await user.click(screen.getByRole("link", { name: /ajustes/i }));
      expect(screen.getByRole("heading", { level: 2, name: "Extras" })).toBeInTheDocument();

      const viewWrappedButton = screen.getByRole("button", { name: /ver wrapped/i });
      await user.click(viewWrappedButton);

      // Wait for Canvas API aggregation to finish and render Slide 1 (Portada)
      expect(
        await screen.findByText(/hola, andrea\./i, undefined, { timeout: 5000 }),
      ).toBeInTheDocument();
      expect(screen.getByText(/tu año en canvas,/i)).toBeInTheDocument();

      // Toggle background music mute/unmute control
      const muteButton = screen.getByRole("button", { name: /silenciar música de fondo/i });
      await user.click(muteButton);
      expect(screen.getByRole("button", { name: /activar música de fondo/i })).toBeInTheDocument();

      // Advance to Interstitial #1 ("Entre clases, trasnochos y entregas...")
      const nextButton = screen.getByRole("button", { name: /^siguiente$/i });
      await user.click(nextButton);
      expect(
        await screen.findByRole("heading", { name: /entre clases, trasnochos y entregas/i }),
      ).toBeInTheDocument();

      // Advance to Overview slide ("Tu año en números")
      await user.click(nextButton);
      expect(
        await screen.findByRole("heading", { name: /completaste 1 entrega/i }),
      ).toBeInTheDocument();

      // Pause and resume playback control
      const pauseButton = screen.getByRole("button", { name: /pausar reproducción/i });
      await user.click(pauseButton);
      expect(screen.getByRole("button", { name: /reanudar reproducción/i })).toBeInTheDocument();

      // Jump directly to Grades slide via progress tab (fixture has 87.5/100 = 17.50/20)
      const gradesTab = screen.getByRole("tab", { name: /ir a rendimiento académico/i });
      await user.click(gradesTab);
      expect(
        await screen.findByRole("heading", { name: /así cerraron tus evaluaciones/i }),
      ).toBeInTheDocument();
      expect(screen.getByText("17.50")).toBeInTheDocument();

      // Jump directly to final Summary card slide via its progress tab
      const summaryTab = screen.getByRole("tab", { name: /ir a tarjeta resumen/i });
      await user.click(summaryTab);
      expect(await screen.findByText(/el año de andrea/i)).toBeInTheDocument();

      // Download PNG rendered via HTML5 Canvas
      const downloadButton = screen.getByRole("button", { name: /descargar png/i });
      await user.click(downloadButton);
      await waitFor(() => {
        expect(canvasExportMock.clickSpy).toHaveBeenCalledTimes(1);
      });
    } finally {
      canvasExportMock.restore();
      vi.useRealTimers();
    }
  });

  it("shows an error fallback with retry button when Canvas courses request fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2026-07-15T18:00:00Z"));
    mswServer.use(
      http.get("*/canvas/api/v1/courses", () =>
        HttpResponse.json({ errors: [{ message: "Server error" }] }, { status: 500 }),
      ),
    );

    try {
      const user = userEvent.setup();
      await authenticateWithPat(user);

      await user.click(screen.getByRole("link", { name: /ajustes/i }));
      await user.click(screen.getByRole("button", { name: /ver wrapped/i }));

      expect(
        await screen.findByText(/no se pudo generar tu wrapped/i, undefined, { timeout: 5000 }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /reintentar/i })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides the Wrapped entry in Settings outside January and July", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2026-12-18T18:00:00Z"));

    try {
      const user = userEvent.setup();
      await authenticateWithPat(user);

      await user.click(screen.getByRole("link", { name: /ajustes/i }));
      expect(screen.getByRole("heading", { level: 2, name: "Extras" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /ver wrapped/i })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
