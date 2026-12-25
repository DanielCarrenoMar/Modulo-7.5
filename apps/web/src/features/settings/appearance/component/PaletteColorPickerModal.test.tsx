import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PaletteColorPickerModal } from "./PaletteColorPickerModal.tsx";

describe("PaletteColorPickerModal brightness slider", () => {
  it("positions the brightness thumb at the top for 100% value and updates to match mouse and touch positions", () => {
    const onSave = vi.fn<(color: string) => void>();

    render(
      <PaletteColorPickerModal
        isOpen
        label="Primario"
        initialColor="#ff0000"
        defaultColor="#ff0000"
        onCancel={vi.fn<() => void>()}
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

  it("renders a color preview swatch on the left of the RGB inputs that updates with the selected color", () => {
    render(
      <PaletteColorPickerModal
        isOpen
        label="Color de materia"
        initialColor="#112233"
        defaultColor="#112233"
        onCancel={vi.fn<() => void>()}
        onSave={vi.fn<(color: string) => void>()}
      />,
    );

    const swatch = screen.getByRole("img", { name: /color seleccionado/i });
    const redInput = screen.getByLabelText("Rojo (R)");

    expect(swatch.style.backgroundColor).toBe("rgb(17, 34, 51)");
    expect(
      Boolean(swatch.compareDocumentPosition(redInput) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    fireEvent.change(redInput, { target: { value: "255" } });
    expect(swatch.style.backgroundColor).toBe("rgb(255, 34, 51)");
  });

  it("does not render opacity controls and always saves an opaque hex color", () => {
    const onSave = vi.fn<(color: string) => void>();

    render(
      <PaletteColorPickerModal
        isOpen
        label="Primario"
        initialColor="#11223380"
        defaultColor="#112233"
        onCancel={vi.fn<() => void>()}
        onSave={onSave}
      />,
    );

    expect(screen.getByLabelText("Brillo")).toBeInTheDocument();
    expect(screen.queryByLabelText("Opacidad")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Alfa (A)")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /guardar/i }));
    expect(onSave).toHaveBeenCalledWith("#112233");
  });

  it("locks background scroll, ignores pull-to-refresh, and prevents touch scrolling while open", () => {
    const { unmount } = render(
      <PaletteColorPickerModal
        isOpen
        label="Color de Cálculo Diferencial."
        initialColor="#3e56dd"
        defaultColor="#3e56dd"
        onCancel={vi.fn<() => void>()}
        onSave={vi.fn<(color: string) => void>()}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: /selector de color/i });
    expect(dialog).toHaveAttribute("data-pull-to-refresh-ignore", "true");
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.style.overscrollBehavior).toBe("none");

    unmount();
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.style.overscrollBehavior).toBe("");
  });

  it("dismisses when swiped down on the sheet header, but ignores drags inside the color picker controls", () => {
    const onCancel = vi.fn<() => void>();

    render(
      <PaletteColorPickerModal
        isOpen
        label="Color de Cálculo Diferencial."
        initialColor="#3e56dd"
        defaultColor="#3e56dd"
        onCancel={onCancel}
        onSave={vi.fn<(color: string) => void>()}
      />,
    );

    // Dragging inside the brightness slider must not close the sheet
    const brightnessSlider = screen.getByLabelText("Brillo");
    fireEvent.pointerDown(brightnessSlider, { pointerId: 1, pointerType: "touch", clientY: 100 });
    fireEvent.pointerMove(brightnessSlider, { pointerId: 1, pointerType: "touch", clientY: 220 });
    fireEvent.pointerUp(brightnessSlider, { pointerId: 1, pointerType: "touch", clientY: 220 });
    expect(onCancel).not.toHaveBeenCalled();

    // Swiping down on the sheet header closes the modal
    const header = screen.getByText("Color de Cálculo Diferencial.");
    fireEvent.pointerDown(header, { pointerId: 2, pointerType: "touch", clientY: 100 });
    fireEvent.pointerMove(header, { pointerId: 2, pointerType: "touch", clientY: 210 });
    fireEvent.pointerUp(header, { pointerId: 2, pointerType: "touch", clientY: 210 });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
