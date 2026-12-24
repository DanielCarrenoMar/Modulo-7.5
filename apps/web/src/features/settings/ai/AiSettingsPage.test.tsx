import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { App } from "../../../App.tsx";
import { authenticateWithPat } from "../../../test/helpers.ts";
import { mswServer } from "../../../test/msw.ts";

describe("Settings > Extras > IA", () => {
  it("shows no default model before API key, then loads all provider models into the dropdown once the API key is entered", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("https://api.openai.com/v1/models", () =>
        HttpResponse.json({
          data: [{ id: "gpt-4.1-nano" }, { id: "gpt-4o-mini" }],
        }),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));

    expect(screen.getByRole("heading", { name: /^extras$/i })).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /^ia/i }));

    expect(await screen.findByText(/conectar ia/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/tu api key se guarda únicamente de forma local/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: /usar proxy del worker/i }),
    ).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/proveedor/i), "openai");
    const modelSelect = screen.getByLabelText(/^modelo$/i) as HTMLSelectElement;
    expect(modelSelect.value).toBe("");
    expect(modelSelect).toBeDisabled();

    await user.type(screen.getByLabelText(/^api key$/i), "sk-openai-settings");

    expect(await screen.findByText(/2 modelos disponibles/i)).toBeInTheDocument();
    expect(modelSelect).not.toBeDisabled();

    await user.selectOptions(modelSelect, "gpt-4.1-nano");
    await user.selectOptions(screen.getByLabelText(/nivel de esfuerzo/i), "high");
    await user.click(screen.getByRole("button", { name: /guardar configuración/i }));

    expect(await screen.findByRole("heading", { name: /^extras$/i })).toBeInTheDocument();
    expect(screen.getByText(/gpt-4\.1-nano · esfuerzo: alto/i)).toBeInTheDocument();

    // Verify persistence across remount
    cleanup();
    window.history.replaceState({}, "", "/");
    render(<App />);
    await user.click(await screen.findByRole("link", { name: /ajustes/i }));
    expect(await screen.findByText(/gpt-4\.1-nano · esfuerzo: alto/i)).toBeInTheDocument();
  });
});
