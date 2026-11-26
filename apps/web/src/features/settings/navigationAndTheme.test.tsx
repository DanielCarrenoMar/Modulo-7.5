import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import { authenticateWithPat, setSystemPrefersDark } from "../../test/helpers.ts";

function selectThemeOption(user: ReturnType<typeof userEvent.setup>, labelPattern: RegExp) {
  const option =
    screen.queryByRole("radio", { name: labelPattern }) ??
    screen.getByRole("button", { name: labelPattern });
  return user.click(option);
}

describe("mobile bottom navigation, header titles, settings icon, and theme persistence", () => {
  it("renders bottom navigation without settings, shows settings gear in header, and updates header title per route", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    const header = screen.getByRole("banner");
    const nav = screen.getByRole("navigation");
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /modulo 7\.5/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Mis materias" })).toBeInTheDocument();

    const homeLink = screen.getByRole("link", { name: /inicio|materias/i });
    const calendarLink = screen.getByRole("link", { name: /calendario/i });
    const activityLink = screen.getByRole("link", { name: /novedades/i });
    const settingsLink = screen.getByRole("link", { name: /ajustes/i });

    expect(nav).toContainElement(homeLink);
    expect(nav).toContainElement(calendarLink);
    expect(nav).toContainElement(activityLink);
    expect(nav).not.toContainElement(settingsLink);
    expect(header).toContainElement(settingsLink);

    await user.click(calendarLink);
    expect(await screen.findByText("Entrega 1: Documento de Requisitos")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Calendario de entregas" }),
    ).toBeInTheDocument();

    await user.click(activityLink);
    expect(await screen.findByText(/17\.50\s*\/\s*20/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Novedades" })).toBeInTheDocument();

    await user.click(settingsLink);
    expect(await screen.findByText(/tema|apariencia/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Ajustes" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /modulo 7\.5/i })).toBeInTheDocument();

    await user.click(homeLink);
    expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Mis materias" })).toBeInTheDocument();
  });

  it("persists Claro, Oscuro, and Sistema theme preferences and syncs .dark on documentElement", async () => {
    const user = userEvent.setup();
    setSystemPrefersDark(false);

    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));

    await selectThemeOption(user, /oscuro/i);
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    firstRender.unmount();
    const secondRender = render(<App />);
    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await selectThemeOption(user, /claro/i);
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    secondRender.unmount();
    const thirdRender = render(<App />);
    await screen.findByText("Ingeniería de Software II");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await selectThemeOption(user, /sistema/i);
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    setSystemPrefersDark(true);
    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    setSystemPrefersDark(false);
    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });

    thirdRender.unmount();
    setSystemPrefersDark(true);
    render(<App />);
    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });
  });
});
