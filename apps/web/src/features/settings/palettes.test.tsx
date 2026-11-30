import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import { authenticateWithPat, createNetworkRequestTracker } from "../../test/helpers.ts";

function setColorInputValue(input: HTMLElement, hexValue: string): void {
  fireEvent.input(input, { target: { value: hexValue } });
  fireEvent.change(input, { target: { value: hexValue } });
}

async function openAppearanceSettings(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("link", { name: /ajustes/i }));
  await user.click(await screen.findByRole("link", { name: /apariencia/i }));
}

function getPaletteContainer(): HTMLElement {
  const heading = screen.getByRole("heading", { name: /paletas/i });
  let current: HTMLElement | null = heading;
  while (current && current !== document.body) {
    if (
      current.tagName === "SECTION" ||
      current.tagName === "ARTICLE" ||
      current.className.includes("rounded-2xl")
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return document.body;
}

describe("local predefined and custom color palettes without server persistence", () => {
  it("applies predefined palettes to semantic CSS tokens, persists locally across reload, and sends zero network requests", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await openAppearanceSettings(user);

    expect(screen.queryByRole("heading", { name: /modo visual/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^claro$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^oscuro$/i })).toBeInTheDocument();

    const paletteSection = getPaletteContainer();
    const presetButtons = within(paletteSection)
      .getAllByRole("button")
      .filter((button) => {
        const label = button.textContent?.trim() ?? "";
        return (
          label.length > 0 &&
          !/^(claro|oscuro|sistema|crear paleta|nueva paleta|restablecer)/i.test(label)
        );
      });
    expect(presetButtons.length).toBeGreaterThanOrEqual(2);

    const chosenPreset = presetButtons[0];
    if (!chosenPreset) {
      throw Error("Expected at least one predefined palette button");
    }
    const chosenLabel = chosenPreset.textContent?.trim() ?? "";

    const tracker = createNetworkRequestTracker();
    try {
      await user.click(chosenPreset);

      const rootStyle = document.documentElement.style;
      expect(rootStyle.getPropertyValue("--surface-bg").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--surface-card").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--text-primary").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--brand-primary").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--brand-secondary").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--danger").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--brand-primary-hover").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--brand-secondary-soft").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--danger-soft").trim()).not.toBe("");

      const expectedPrimary = rootStyle.getPropertyValue("--brand-primary").trim();
      expect(tracker.getRequests()).toHaveLength(0);

      firstRender.unmount();
      render(<App />);
      await screen.findByText("Ingeniería de Software II");

      expect(document.documentElement.style.getPropertyValue("--brand-primary").trim()).toBe(
        expectedPrimary,
      );
      await openAppearanceSettings(user);
      expect(screen.getByRole("button", { name: chosenLabel })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(
        tracker
          .getRequests()
          .filter((req) => req.method !== "GET" || /palette|theme|custom_data/i.test(req.url)),
      ).toHaveLength(0);
    } finally {
      tracker.stop();
    }
  });

  it("creates a custom local palette with live preview, auto-derived tokens, persistence, and zero network calls", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await openAppearanceSettings(user);

    const tracker = createNetworkRequestTracker();
    try {
      await user.click(screen.getByRole("button", { name: /crear paleta|nueva paleta/i }));

      const nameInput = await screen.findByLabelText(/nombre.*paleta|nombre/i);
      await user.clear(nameInput);
      await user.type(nameInput, "UCAB Bosque");

      setColorInputValue(screen.getByLabelText(/fondo|superficie base|--surface-bg/i), "#f4f7f5");
      setColorInputValue(
        screen.getByLabelText(/tarjeta|superficie tarjeta|--surface-card/i),
        "#ffffff",
      );
      setColorInputValue(screen.getByLabelText(/texto principal|--text-primary/i), "#1b2e24");
      setColorInputValue(
        screen.getByLabelText(/^primario$|color primario|marca principal|--brand-primary/i),
        "#1f6f50",
      );
      setColorInputValue(
        screen.getByLabelText(/^secundario$|color secundario|acento|--brand-secondary/i),
        "#2c8c6b",
      );
      setColorInputValue(screen.getByLabelText(/peligro|alerta|--danger/i), "#c8372d");

      const previewRegion = screen.getByTestId("palette-live-preview");
      expect(previewRegion).toHaveStyle({ "--brand-primary": "#1f6f50" });

      await user.click(screen.getByRole("button", { name: /guardar paleta|guardar/i }));

      expect(await screen.findByText("UCAB Bosque")).toBeInTheDocument();

      const rootStyle = document.documentElement.style;
      expect(rootStyle.getPropertyValue("--brand-primary").trim().toLowerCase()).toBe("#1f6f50");
      expect(rootStyle.getPropertyValue("--brand-secondary").trim().toLowerCase()).toBe("#2c8c6b");
      expect(rootStyle.getPropertyValue("--danger").trim().toLowerCase()).toBe("#c8372d");
      expect(rootStyle.getPropertyValue("--surface-elevated").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--surface-border").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--text-secondary").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--brand-primary-hover").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--brand-secondary-soft").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--brand-secondary-border").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--danger-soft").trim()).not.toBe("");
      expect(rootStyle.getPropertyValue("--danger-border").trim()).not.toBe("");
      expect(tracker.getRequests()).toHaveLength(0);

      firstRender.unmount();
      render(<App />);
      await screen.findByText("Ingeniería de Software II");

      expect(
        document.documentElement.style.getPropertyValue("--brand-primary").trim().toLowerCase(),
      ).toBe("#1f6f50");
      await openAppearanceSettings(user);
      expect(await screen.findByText("UCAB Bosque")).toBeInTheDocument();
      expect(
        tracker
          .getRequests()
          .filter((req) => req.method !== "GET" || /palette|theme|custom_data/i.test(req.url)),
      ).toHaveLength(0);
    } finally {
      tracker.stop();
    }
  });

  it("edits an existing custom palette locally, updates CSS tokens immediately, and sends zero network calls", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await openAppearanceSettings(user);

    await user.click(screen.getByRole("button", { name: /crear paleta|nueva paleta/i }));
    await user.type(await screen.findByLabelText(/nombre.*paleta|nombre/i), "UCAB Bosque");
    setColorInputValue(
      screen.getByLabelText(/^primario$|color primario|marca principal|--brand-primary/i),
      "#1f6f50",
    );
    await user.click(screen.getByRole("button", { name: /guardar paleta|guardar/i }));
    await screen.findByText("UCAB Bosque");

    const tracker = createNetworkRequestTracker();
    try {
      await user.click(await screen.findByRole("button", { name: /editar.*UCAB Bosque|editar/i }));

      const nameInput = await screen.findByLabelText(/nombre.*paleta|nombre/i);
      await user.clear(nameInput);
      await user.type(nameInput, "UCAB Esmeralda");
      setColorInputValue(
        screen.getByLabelText(/^primario$|color primario|marca principal|--brand-primary/i),
        "#0f766e",
      );
      await user.click(screen.getByRole("button", { name: /guardar paleta|guardar/i }));

      expect(await screen.findByText("UCAB Esmeralda")).toBeInTheDocument();
      expect(
        document.documentElement.style.getPropertyValue("--brand-primary").trim().toLowerCase(),
      ).toBe("#0f766e");
      expect(tracker.getRequests()).toHaveLength(0);

      firstRender.unmount();
      render(<App />);
      await screen.findByText("Ingeniería de Software II");
      expect(
        document.documentElement.style.getPropertyValue("--brand-primary").trim().toLowerCase(),
      ).toBe("#0f766e");
      expect(
        tracker
          .getRequests()
          .filter((req) => req.method !== "GET" || /palette|theme|custom_data/i.test(req.url)),
      ).toHaveLength(0);
    } finally {
      tracker.stop();
    }
  });

  it("duplicates a palette into an independent editable local custom palette with zero network calls", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await openAppearanceSettings(user);

    const tracker = createNetworkRequestTracker();
    try {
      expect(
        screen.getByRole("button", { name: /personalizar plantilla claro/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /personalizar plantilla oscuro/i }),
      ).toBeInTheDocument();

      const templateEditButtons = screen.getAllByRole("button", {
        name: /personalizar plantilla/i,
      });
      const firstTemplateEdit = templateEditButtons[0];
      if (!firstTemplateEdit) {
        throw Error("Expected at least one template edit palette button");
      }
      await user.click(firstTemplateEdit);

      const nameInput = await screen.findByLabelText(/nombre.*paleta|nombre/i);
      await user.clear(nameInput);
      await user.type(nameInput, "Copia Personalizada");
      setColorInputValue(
        screen.getByLabelText(/^primario$|color primario|marca principal|--brand-primary/i),
        "#7c3aed",
      );
      await user.click(screen.getByRole("button", { name: /guardar paleta|guardar/i }));

      expect(await screen.findByText("Copia Personalizada")).toBeInTheDocument();
      expect(
        document.documentElement.style.getPropertyValue("--brand-primary").trim().toLowerCase(),
      ).toBe("#7c3aed");
      expect(
        tracker
          .getRequests()
          .filter((req) => req.method !== "GET" || /palette|theme|custom_data/i.test(req.url)),
      ).toHaveLength(0);
    } finally {
      tracker.stop();
    }
  });

  it("deletes a custom palette, clears custom CSS token overrides, persists removal, and makes zero network calls", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await openAppearanceSettings(user);

    await user.click(screen.getByRole("button", { name: /crear paleta|nueva paleta/i }));
    await user.type(await screen.findByLabelText(/nombre.*paleta|nombre/i), "Paleta Temporal");
    setColorInputValue(
      screen.getByLabelText(/^primario$|color primario|marca principal|--brand-primary/i),
      "#9333ea",
    );
    await user.click(screen.getByRole("button", { name: /guardar paleta|guardar/i }));
    await screen.findByText("Paleta Temporal");

    const tracker = createNetworkRequestTracker();
    try {
      await user.click(
        await screen.findByRole("button", {
          name: /eliminar.*Paleta Temporal|borrar.*Paleta Temporal|eliminar/i,
        }),
      );

      expect(screen.queryByText("Paleta Temporal")).not.toBeInTheDocument();
      expect(document.documentElement.style.getPropertyValue("--brand-primary").trim()).toBe("");
      expect(tracker.getRequests()).toHaveLength(0);

      firstRender.unmount();
      render(<App />);
      await openAppearanceSettings(user);
      expect(screen.queryByText("Paleta Temporal")).not.toBeInTheDocument();
      expect(document.documentElement.style.getPropertyValue("--brand-primary").trim()).toBe("");
      expect(
        tracker
          .getRequests()
          .filter((req) => req.method !== "GET" || /palette|theme|custom_data/i.test(req.url)),
      ).toHaveLength(0);
    } finally {
      tracker.stop();
    }
  });

  it("resets an active palette back to the default Claro/Oscuro institutional tokens with zero network calls", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await openAppearanceSettings(user);

    await user.click(screen.getByRole("button", { name: /crear paleta|nueva paleta/i }));
    await user.type(await screen.findByLabelText(/nombre.*paleta|nombre/i), "Paleta Activa");
    setColorInputValue(
      screen.getByLabelText(/^primario$|color primario|marca principal|--brand-primary/i),
      "#b45309",
    );
    await user.click(screen.getByRole("button", { name: /guardar paleta|guardar/i }));
    expect(
      document.documentElement.style.getPropertyValue("--brand-primary").trim().toLowerCase(),
    ).toBe("#b45309");

    const tracker = createNetworkRequestTracker();
    try {
      await user.click(
        await screen.findByRole("button", { name: /restablecer|por defecto|predeterminad/i }),
      );

      const rootStyle = document.documentElement.style;
      expect(rootStyle.getPropertyValue("--brand-primary").trim()).toBe("");
      expect(rootStyle.getPropertyValue("--surface-bg").trim()).toBe("");
      expect(rootStyle.getPropertyValue("--danger").trim()).toBe("");
      expect(tracker.getRequests()).toHaveLength(0);

      firstRender.unmount();
      render(<App />);
      await screen.findByText("Ingeniería de Software II");
      expect(document.documentElement.style.getPropertyValue("--brand-primary").trim()).toBe("");
      expect(
        tracker
          .getRequests()
          .filter((req) => req.method !== "GET" || /palette|theme|custom_data/i.test(req.url)),
      ).toHaveLength(0);
    } finally {
      tracker.stop();
    }
  });

  it("opens the @uiw/react-color picker modal with RGBA inputs, Por defecto, Cancelar, and Guardar actions", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await openAppearanceSettings(user);

    await user.click(screen.getByRole("button", { name: /crear paleta|nueva paleta/i }));
    await user.click(screen.getByRole("button", { name: /selector visual \(brandPrimary\)/i }));

    const dialog = await screen.findByRole("dialog", { name: /selector de color/i });
    const rInput = within(dialog).getByLabelText("Rojo (R)");
    const gInput = within(dialog).getByLabelText("Verde (G)");
    const bInput = within(dialog).getByLabelText("Azul (B)");
    const aInput = within(dialog).getByLabelText("Alfa (A)");

    expect(aInput).toHaveValue(255);

    fireEvent.change(rInput, { target: { value: "14" } });
    fireEvent.change(gInput, { target: { value: "22" } });
    fireEvent.change(bInput, { target: { value: "26" } });
    await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

    expect(screen.queryByRole("dialog", { name: /selector de color/i })).not.toBeInTheDocument();
    expect(screen.getByTestId("palette-live-preview")).toHaveStyle({
      "--brand-primary": "#0e161a",
    });

    await user.click(screen.getByRole("button", { name: /selector visual \(brandPrimary\)/i }));
    const reopened = await screen.findByRole("dialog", { name: /selector de color/i });
    await user.click(within(reopened).getByRole("button", { name: /por defecto/i }));
    await user.click(within(reopened).getByRole("button", { name: /guardar/i }));

    expect(screen.getByTestId("palette-live-preview")).toHaveStyle({
      "--brand-primary": "#3463a7",
    });

    await user.type(await screen.findByLabelText(/nombre.*paleta|nombre/i), "Mi Verde");
    setColorInputValue(
      screen.getByLabelText(/^primario$|color primario|marca principal|--brand-primary/i),
      "#1f6f50",
    );
    await user.click(screen.getByRole("button", { name: /guardar paleta|guardar/i }));
    await screen.findByText("Mi Verde");

    await user.click(await screen.findByRole("button", { name: /^editar mi verde$/i }));
    await user.click(screen.getByRole("button", { name: /selector visual \(brandPrimary\)/i }));
    const editDialog = await screen.findByRole("dialog", { name: /selector de color/i });
    fireEvent.change(within(editDialog).getByLabelText("Rojo (R)"), { target: { value: "10" } });
    await user.click(within(editDialog).getByRole("button", { name: /por defecto/i }));
    await user.click(within(editDialog).getByRole("button", { name: /guardar/i }));

    expect(screen.getByTestId("palette-live-preview")).toHaveStyle({
      "--brand-primary": "#1f6f50",
    });
  });
});
