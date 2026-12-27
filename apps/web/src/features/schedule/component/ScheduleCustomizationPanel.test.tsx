import { cloneDefaultScheduleCustomization, type ScheduleCustomization } from "@modulo7/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ScheduleCustomizationPanel } from "./ScheduleCustomizationPanel.tsx";

function Harness({
  initial = cloneDefaultScheduleCustomization(),
  onClose = vi.fn<() => void>(),
  onChangeSpy = vi.fn<(next: ScheduleCustomization) => void>(),
}: {
  initial?: ScheduleCustomization;
  onClose?: () => void;
  onChangeSpy?: (next: ScheduleCustomization) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <ScheduleCustomizationPanel
      customization={value}
      onChange={(next) => {
        setValue(next);
        onChangeSpy(next);
      }}
      onClose={onClose}
    />
  );
}

describe("ScheduleCustomizationPanel", () => {
  it("switches across all customization categories and updates selected square options", async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn<(next: ScheduleCustomization) => void>();
    render(<Harness onChangeSpy={onChangeSpy} />);

    // Bloques (initial category)
    expect(screen.getByRole("tab", { name: "Bloques" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("button", { name: "Outline" }));
    expect(onChangeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ blockStyle: "outline" }),
    );
    await user.click(screen.getByRole("button", { name: "Punteado" }));
    expect(onChangeSpy).toHaveBeenLastCalledWith(expect.objectContaining({ blockStyle: "dotted" }));

    // Esquinas
    await user.click(screen.getByRole("tab", { name: "Esquinas" }));
    await user.click(screen.getByRole("button", { name: "Rectas" }));
    expect(onChangeSpy).toHaveBeenLastCalledWith(expect.objectContaining({ cornerStyle: "sharp" }));

    // Grilla
    await user.click(screen.getByRole("tab", { name: "Grilla" }));
    await user.click(screen.getByRole("button", { name: "Punteadas" }));
    expect(onChangeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ gridLineStyle: "dashed" }),
    );

    // Fuente
    await user.click(screen.getByRole("tab", { name: "Fuente" }));
    await user.click(screen.getByRole("button", { name: "Geométrica" }));
    expect(onChangeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ fontPreset: "geometric" }),
    );

    // Datos toggles
    await user.click(screen.getByRole("tab", { name: "Datos" }));
    const roomToggle = screen.getByRole("checkbox", { name: "Salón" });
    expect(roomToggle).toHaveAttribute("aria-checked", "true");
    await user.click(roomToggle);
    expect(roomToggle).toHaveAttribute("aria-checked", "false");

    // Reset restores defaults
    await user.click(screen.getByRole("button", { name: /restablecer/i }));
    expect(onChangeSpy).toHaveBeenLastCalledWith(cloneDefaultScheduleCustomization());
    expect(screen.getByRole("checkbox", { name: "Salón" })).toHaveAttribute("aria-checked", "true");
  });

  it("closes on Escape key and close button", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn<() => void>();
    render(<Harness onClose={onClose} />);

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /cerrar personalización/i }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
