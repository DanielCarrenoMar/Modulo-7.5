import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../../app/queryClient.ts";
import { createAppRoutes } from "../../../app/router.tsx";
import { setStoredPat } from "../../../lib/auth/canvasSession.ts";
import { authenticateWithPat } from "../../../test/helpers.ts";
import {
  getLinkedGraderFile,
  getReadyGraderVariants,
} from "../../../lib/sync/graderService.ts";

function installActiveGoogleSession(): void {
  localStorage.setItem(
    "modulo7:google-drive-session",
    JSON.stringify({
      accessToken: "ya29.grader-token",
      expiresAt: Date.now() + 3_600_000,
      email: "student@ucab.edu.ve",
    }),
  );
}

describe("Grader settings page with Google session-only integration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    localStorage.removeItem("modulo7:grader-linked-files");
    localStorage.removeItem("modulo7:grader-sync-config");
    localStorage.removeItem("modulo7:google-drive-session");
  });

  it("prompts for Google sign-in and hides sync options when Google session is inactive", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    const graderLink = await screen.findByRole("link", { name: /grader/i });
    expect(graderLink).toHaveAttribute("href", "/settings/grader");

    await user.click(graderLink);
    expect(await screen.findByRole("heading", { level: 1, name: /grader/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Iniciar sesión con Google" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "Activar conexión con Grader" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Opciones de sincronización")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "Sincronizar materias con Grader" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "Sincronizar evaluaciones con Grader" }),
    ).not.toBeInTheDocument();
  });

  it("enables sync options immediately when Google session is active without picking files", async () => {
    installActiveGoogleSession();

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    expect(
      screen.getByText(/Sesión de Google activa \(student@ucab\.edu\.ve\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Activa")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Sincronizar materias con Grader" })).toBeEnabled();
    expect(
      screen.getByRole("switch", { name: "Sincronizar evaluaciones con Grader" }),
    ).toBeEnabled();
  });

  it("shows a message when Drive discovery finds no Grader sync folder", async () => {
    installActiveGoogleSession();

    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(await screen.findByRole("link", { name: /grader/i }));

    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ files: [] }), { status: 200 })),
    );

    await user.click(screen.getByRole("button", { name: "Sincronizar materias ahora" }));

    const messages = await screen.findAllByText(
      "Primero tienes que activar la opción de sincronización con Google Drive en Grader.",
    );
    expect(messages.length).toBeGreaterThanOrEqual(1);
    expect(getReadyGraderVariants()).toEqual([]);
  });

  it("migrates legacy single-file localStorage shape to externalChanges slot", () => {
    localStorage.setItem(
      "modulo7:grader-linked-files",
      JSON.stringify({
        prod: {
          variant: "prod",
          fileId: "legacy-id",
          name: "external_changes.json",
          mimeType: "application/json",
          folderPath: "Grader com.app.grader/data",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
      }),
    );

    expect(getLinkedGraderFile("prod", "externalChanges")).toMatchObject({
      variant: "prod",
      fileKind: "externalChanges",
      fileId: "legacy-id",
    });
    expect(getReadyGraderVariants()).toEqual([]);
  });

  it("always navigates back to /settings when clicking Back, ignoring history", async () => {
    const user = userEvent.setup();
    setStoredPat("pat-valid-token");

    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ["/schedule", "/settings/grader"],
      initialIndex: 1,
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("heading", { level: 1, name: /grader/i })).toBeInTheDocument();

    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: /volver/i }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings");
    });
  });
});
