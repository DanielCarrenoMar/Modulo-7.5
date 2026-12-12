import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import { authenticateWithPat } from "../../test/helpers.ts";

describe("Privacy Policy and Terms of Service pages", () => {
  it("renders separate public pages at /privacy and /terms and links to both from the landing page", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/");
    render(<App />);

    const privacyLink = screen.getByRole("link", { name: /^política de privacidad$/i });
    const termsLink = screen.getByRole("link", { name: /^condiciones de servicio$/i });
    expect(privacyLink).toHaveAttribute("href", "/privacy");
    expect(termsLink).toHaveAttribute("href", "/terms");

    await user.click(privacyLink);
    expect(
      await screen.findByRole("heading", { level: 2, name: /^política de privacidad$/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 2, name: /^condiciones de servicio$/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("https://www.googleapis.com/auth/drive.file")).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: /política de datos de usuario de los servicios api de google/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /volver al inicio/i })).toHaveAttribute("href", "/");

    await user.click(screen.getByRole("link", { name: /^condiciones de servicio$/i }));
    expect(
      await screen.findByRole("heading", { level: 2, name: /^condiciones de servicio$/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 2, name: /^política de privacidad$/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /volver al inicio/i })).toHaveAttribute("href", "/");
  });

  it("links to About, developer socials, repository, and legal pages from Settings with back navigation", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /acerca de la app/i }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Acerca de la app" }),
    ).toBeInTheDocument();

    expect(screen.getByRole("link", { name: /linkedin/i })).toHaveAttribute(
      "href",
      "https://www.linkedin.com/in/daniel-carre%C3%B1o-6209b1362",
    );
    expect(screen.getByRole("link", { name: /^x$/i })).toHaveAttribute(
      "href",
      "https://x.com/danielcarrenoma",
    );
    const githubLinks = screen.getAllByRole("link", { name: /github/i });
    expect(githubLinks.map((link) => link.getAttribute("href"))).toEqual(
      expect.arrayContaining([
        "https://github.com/DanielCarrenoMar",
        "https://github.com/davijuan69",
        "https://github.com/DanielCarrenoMar/Modulo-7.5",
      ]),
    );

    const privacyLink = screen.getByRole("link", { name: /^política de privacidad$/i });
    const termsLink = screen.getByRole("link", { name: /^condiciones de servicio$/i });
    expect(privacyLink).toHaveAttribute("href", "/settings/privacy-policy");
    expect(termsLink).toHaveAttribute("href", "/settings/terms");

    await user.click(privacyLink);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Política de Privacidad" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /^política de privacidad$/i }),
    ).toBeInTheDocument();

    const header = screen.getByRole("banner");
    await user.click(within(header).getByRole("button", { name: /volver/i }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Acerca de la app" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /^condiciones de servicio$/i }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Condiciones de Servicio" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /^condiciones de servicio$/i }),
    ).toBeInTheDocument();
  });
});
