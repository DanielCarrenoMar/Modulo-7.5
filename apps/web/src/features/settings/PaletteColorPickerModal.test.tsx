import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PaletteColorPickerModal } from "./component/PaletteColorPickerModal.tsx";

describe("PaletteColorPickerModal brightness slider", () => {
  it("positions the brightness thumb at the top for 100% value and updates to match mouse and touch positions", () => {
    const onSave = vi.fn();

    render(
      <PaletteColorPickerModal
        isOpen
        label="Primario"
        initialColor="#ff0000"
        defaultColor="#ff0000"
        onCancel={vi.fn()}
        onSave={onSave}
      />,
    );

    const brightnessSlider = screen.getByLabelText("Brillo");
    const interactive = brightnessSlider.lastElementChild as HTMLElement;
    const thumb = interactive.firstElementChild as HTMLElement;

    // #ff0000 has v = 100, so thumb must be at top (0%), not inverted at bottom (100%).
    expect(thumb.style.top).toBe("0%");

    vi.spyOn(interactive, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 10,
      bottom: 220,
      width: 10,
      height: 220,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Mouse down at 75% down (y = 165 of 220) -> v = 25 -> thumb stays at 75%.
    fireEvent.mouseDown(interactive, { clientX: 5, clientY: 165 });
    fireEvent.mouseUp(window);
    expect(Number.parseFloat(thumb.style.top)).toBeCloseTo(75, 1);

    // Touch start at 25% down (y = 55 of 220) -> v = 75 -> thumb stays at 25%.
    fireEvent.touchStart(interactive, {
      touches: [{ clientX: 5, clientY: 55, pageX: 5, pageY: 55 }],
      changedTouches: [{ clientX: 5, clientY: 55, pageX: 5, pageY: 55 }],
    });
    fireEvent.touchEnd(window);
    expect(Number.parseFloat(thumb.style.top)).toBeCloseTo(25, 1);

    fireEvent.click(screen.getByRole("button", { name: /guardar/i }));
    expect(onSave).toHaveBeenCalledWith("#bf0000");
  });
});
