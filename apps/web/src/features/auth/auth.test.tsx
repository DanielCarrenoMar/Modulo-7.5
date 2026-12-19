import { MODULO7_SETTINGS_URL, PAT_TUTORIAL_YOUTUBE_URL } from "@modulo7/shared";
import { fixtureCourses, fixtureProfile } from "@modulo7/shared/fixtures";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import { setStoredPat } from "../../lib/auth/canvasSession.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("PAT onboarding, authentication guard, and logout", () => {
  it("shows PAT onboarding without any default token even when navigating to protected routes", async () => {
    const profileRequests = vi.fn<(url: string) => void>();
    mswServer.use(
      http.get("*/canvas/api/v1/*", ({ request }) => {
        profileRequests(request.url);
        return HttpResponse.json({ errors: [{ message: "Unauthorized" }] }, { status: 401 });
      }),
    );

    window.history.replaceState({}, "", "/calendar");
    render(<App />);

    expect(screen.getByText(/necesita un token de acceso/i)).toBeInTheDocument();
    expect(screen.getByText(/revocarlo cuando quieras/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/token|pat/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /entendido, continuar/i }));

    expect(screen.getByRole("img", { name: /módulo 7\.5/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/token|pat/i)).toBeInTheDocument();

    const settingsLink = screen
      .getAllByRole("link")
      .find((link) => link.getAttribute("href") === MODULO7_SETTINGS_URL);
    expect(settingsLink).toBeDefined();

    const tutorialLink = screen.getByRole("link", { name: /ver tutorial en youtube/i });
    expect(tutorialLink).toHaveAttribute("href", PAT_TUTORIAL_YOUTUBE_URL);
    expect(tutorialLink).toHaveAttribute("target", "_blank");
    expect(tutorialLink).toHaveAttribute("rel", "noopener noreferrer");

    await waitFor(() => {
      expect(profileRequests).not.toHaveBeenCalled();
    });
  });

  it("blocks empty/whitespace PAT submission without calling the API", async () => {
    const user = userEvent.setup();
    const profileSpy = vi.fn<() => void>();
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/profile", () => {
        profileSpy();
        return HttpResponse.json(fixtureProfile);
      }),
    );

    render(<App />);
    await user.click(screen.getByRole("button", { name: /entendido, continuar/i }));
    await user.type(screen.getByLabelText(/token|pat/i), "   ");
    await user.click(
      screen.getByRole("button", { name: /guardar|conectar|validar|continuar|entrar|iniciar/i }),
    );

    expect(profileSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("rejects an invalid PAT on 401 and does not persist it locally", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/profile", () =>
        HttpResponse.json({ errors: [{ message: "Invalid access token." }] }, { status: 401 }),
      ),
    );

    const { unmount } = render(<App />);
    await user.click(screen.getByRole("button", { name: /entendido, continuar/i }));
    await user.type(screen.getByLabelText(/token|pat/i), "pat-invalid-token");
    await user.click(
      screen.getByRole("button", { name: /guardar|conectar|validar|continuar|entrar|iniciar/i }),
    );

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(localStorage.length).toBe(0);

    unmount();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /entendido, continuar/i }));
    expect(screen.getByLabelText(/token|pat/i)).toBeInTheDocument();
  });

  it("validates PAT against /users/self/profile, sends Bearer header, persists session, and supports logout", async () => {
    const user = userEvent.setup();
    const authHeaders: Array<string | null> = [];
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/profile", ({ request }) => {
        authHeaders.push(request.headers.get("Authorization"));
        return HttpResponse.json(fixtureProfile);
      }),
    );

    const { unmount } = await authenticateWithPat(user, "pat-ucab-real-123");
    expect(authHeaders).toContain("Bearer pat-ucab-real-123");
    expect(screen.getByText("Ingeniería de Software II")).toBeInTheDocument();

    unmount();
    render(<App />);
    expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
    expect(screen.queryByLabelText(/token|pat/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /sesión y privacidad/i }));
    await user.click(
      screen.getByRole("button", { name: /cerrar sesión|borrar token|desconectar/i }),
    );

    await user.click(await screen.findByRole("button", { name: /entendido, continuar/i }));
    expect(await screen.findByLabelText(/token|pat/i)).toBeInTheDocument();
  });

  it("detects 401 on authenticated requests, prompts for a new PAT, and resumes with the renewed token", async () => {
    const user = userEvent.setup();
    const seenAuthHeaders: Array<string | null> = [];

    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", ({ request }) => {
        const auth = request.headers.get("Authorization");
        seenAuthHeaders.push(auth);
        if (auth === "Bearer pat-ucab-renewed-456") {
          return HttpResponse.json(fixtureCourses);
        }
        return HttpResponse.json(
          { errors: [{ message: "Invalid access token." }] },
          { status: 401 },
        );
      }),
      http.get("*/canvas/api/v1/users/self/profile", ({ request }) => {
        if (request.headers.get("Authorization") === "Bearer pat-ucab-renewed-456") {
          return HttpResponse.json(fixtureProfile);
        }
        return HttpResponse.json(
          { errors: [{ message: "Invalid access token." }] },
          { status: 401 },
        );
      }),
    );

    setStoredPat("pat-ucab-expired-123");
    render(<App />);

    const dialog = await screen.findByRole("dialog", { name: /token de módulo 7 venció/i });
    expect(dialog).toBeInTheDocument();

    // Dismissing keeps the user in the app with the warning banner
    await user.click(screen.getByRole("button", { name: /seguir sin conexión/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText(/tu token de módulo 7 venció/i)).toBeInTheDocument();

    // Reopen from banner and renew with a valid token
    await user.click(screen.getByRole("button", { name: /renovar/i }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/nuevo pat/i), "pat-ucab-renewed-456");
    await user.click(screen.getByRole("button", { name: /guardar nuevo token/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
    expect(seenAuthHeaders).toContain("Bearer pat-ucab-renewed-456");
  });

  it("does not mark the PAT as expired on 403 forbidden responses", async () => {
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () =>
        HttpResponse.json({ errors: [{ message: "Forbidden" }] }, { status: 403 }),
      ),
    );

    setStoredPat("pat-ucab-valid-123");
    render(<App />);

    expect(await screen.findByRole("heading", { name: /mis materias/i })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText(/tu token de módulo 7 venció/i)).not.toBeInTheDocument();
  });
});
