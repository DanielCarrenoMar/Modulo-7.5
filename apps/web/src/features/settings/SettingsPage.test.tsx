import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import { authenticateWithPat, setSystemPrefersDark } from "../../test/helpers.ts";

function selectThemeOption(user: ReturnType<typeof userEvent.setup>, labelPattern: RegExp) {
  const option =
    screen.queryByRole("radio", { name: labelPattern }) ??
    screen.getByRole("button", { name: labelPattern });
  return user.click(option);
}

describe("mobile bottom navigation, header titles, search icon, and theme persistence", () => {
  it("renders 5 bottom navigation items with icons including schedule and settings, shows search icon in header, and supports general search", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2026-12-01T12:00:00Z"));
    try {
      const user = userEvent.setup();
      await authenticateWithPat(user);

      const header = screen.getByRole("banner");
      const nav = screen.getByRole("navigation");
      expect(nav).toBeInTheDocument();
      expect(screen.getByRole("img", { name: /módulo 7\.5/i })).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1, name: "Mis materias" })).toBeInTheDocument();

      const homeLink = screen.getByRole("link", { name: /inicio|materias/i });
      const scheduleLink = screen.getByRole("link", { name: /^horario$/i });
      const calendarLink = screen.getByRole("link", { name: /calendario/i });
      const chatLink = screen.getByRole("link", { name: /chat/i });
      const activityLink = screen.getByRole("link", { name: /novedades/i });
      const settingsLink = screen.getByRole("link", { name: /ajustes/i });
      const searchLink = screen.getByRole("link", { name: /buscar/i });

      expect(nav).toContainElement(scheduleLink);
      expect(nav).toContainElement(calendarLink);
      expect(nav).toContainElement(homeLink);
      expect(nav).toContainElement(chatLink);
      expect(nav).toContainElement(settingsLink);
      expect(header).toContainElement(searchLink);
      expect(header).toContainElement(activityLink);
      expect(header).not.toContainElement(settingsLink);

      await user.click(calendarLink);
      expect(await screen.findByText("Entrega 1: Documento de Requisitos")).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 1, name: "Calendario de entregas" }),
      ).toBeInTheDocument();

      await user.click(within(screen.getByRole("banner")).getByRole("link", { name: /novedades/i }));
      expect(await screen.findByText(/17\.50\s*\/\s*20/)).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1, name: "Novedades" })).toBeInTheDocument();

      await user.click(
        within(screen.getByRole("navigation", { name: /navegación principal/i })).getByRole(
          "link",
          { name: /ajustes/i },
        ),
      );
      expect(screen.getByRole("heading", { level: 1, name: "Ajustes" })).toBeInTheDocument();
      expect(screen.getByRole("img", { name: /módulo 7\.5/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /apariencia/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /almacenamiento local/i })).toBeInTheDocument();

      await user.click(screen.getByRole("link", { name: /apariencia/i }));
      expect(await screen.findByRole("heading", { name: /paletas/i })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: /modo visual/i })).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1, name: "Apariencia" })).toBeInTheDocument();

      await user.click(within(screen.getByRole("banner")).getByRole("link", { name: /buscar/i }));
      expect(screen.getByRole("heading", { level: 1, name: "Buscar" })).toBeInTheDocument();
      const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });
      expect(searchInput).toHaveFocus();
      await user.type(searchInput, "requisitos");
      expect(await screen.findByText("Entrega 1: Documento de Requisitos")).toBeInTheDocument();

      await user.clear(searchInput);
      await user.type(searchInput, "ingenieria");
      expect((await screen.findAllByText("Ingeniería de Software II")).length).toBeGreaterThan(0);
      expect(
        screen.getByRole("heading", { level: 2, name: /materias \(1\)/i }),
      ).toBeInTheDocument();

      await user.click(homeLink);
      expect(await screen.findByText("Ingeniería de Software II")).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1, name: "Mis materias" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("persists Claro, Oscuro, and Sistema theme preferences and syncs .dark on documentElement", async () => {
    const user = userEvent.setup();
    setSystemPrefersDark(false);

    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /apariencia/i }));

    await selectThemeOption(user, /^oscuro$/i);
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    firstRender.unmount();
    const secondRender = render(<App />);
    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /apariencia/i }));
    await selectThemeOption(user, /^claro$/i);
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    secondRender.unmount();
    const thirdRender = render(<App />);
    await screen.findByText("Ingeniería de Software II");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /apariencia/i }));
    await user.click(screen.getByRole("button", { name: /restablecer/i }));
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
