import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import { GOOGLE_DRIVE_SCOPE } from "../../lib/googleDrive/driveClient.ts";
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
    expect(screen.getByText(GOOGLE_DRIVE_SCOPE)).toBeInTheDocument();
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

  it("links to both pages from the end of Settings and supports back navigation", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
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
    expect(await screen.findByRole("heading", { level: 1, name: "Ajustes" })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /^condiciones de servicio$/i }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Condiciones de Servicio" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /^condiciones de servicio$/i }),
    ).toBeInTheDocument();
  });
});
