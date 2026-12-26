import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BottomSheetDialog } from "./BottomSheetDialog.tsx";

function setScrollTop(element: HTMLElement, value: number) {
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    value,
    writable: true,
  });
}

describe("BottomSheetDialog", () => {
  it("closes when swiped down from scrollTop 0 and prevents native scroll during drag", () => {
    const onClose = vi.fn<() => void>();

    render(
      <BottomSheetDialog isOpen ariaLabel="Eventos extraídos" onClose={onClose}>
        <div>Lista de eventos</div>
      </BottomSheetDialog>,
    );

    const panel = screen.getByTestId("bottom-sheet-panel");
    const content = screen.getByText("Lista de eventos");
    setScrollTop(panel, 0);

    fireEvent.touchStart(content, { touches: [{ clientX: 100, clientY: 100 }] });
    const moveEvent = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.defineProperty(moveEvent, "touches", {
      value: [{ clientX: 100, clientY: 220 }],
    });
    act(() => {
      content.dispatchEvent(moveEvent);
    });

    expect(moveEvent.defaultPrevented).toBe(true);
    expect(panel.style.transform).toBe("translateY(120px)");

    fireEvent.touchEnd(content);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not intercept downward swipe when panel content is scrolled down", () => {
    const onClose = vi.fn<() => void>();

    render(
      <BottomSheetDialog isOpen ariaLabel="Eventos extraídos" onClose={onClose}>
        <div>Lista de eventos</div>
      </BottomSheetDialog>,
    );

    const panel = screen.getByTestId("bottom-sheet-panel");
    const content = screen.getByText("Lista de eventos");
    setScrollTop(panel, 120);

    fireEvent.touchStart(content, { touches: [{ clientX: 100, clientY: 100 }] });
    const moveEvent = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.defineProperty(moveEvent, "touches", {
      value: [{ clientX: 100, clientY: 260 }],
    });
    content.dispatchEvent(moveEvent);
    fireEvent.touchEnd(content);

    expect(moveEvent.defaultPrevented).toBe(false);
    expect(panel.style.transform).toBe("");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps scrolling native when the user swipes up first and then drags down in the same gesture", () => {
    const onClose = vi.fn<() => void>();

    render(
      <BottomSheetDialog isOpen ariaLabel="Eventos extraídos" onClose={onClose}>
        <div>Lista de eventos</div>
      </BottomSheetDialog>,
    );

    const panel = screen.getByTestId("bottom-sheet-panel");
    const content = screen.getByText("Lista de eventos");
    setScrollTop(panel, 0);

    fireEvent.touchStart(content, { touches: [{ clientX: 100, clientY: 200 }] });
    fireEvent.touchMove(content, { touches: [{ clientX: 100, clientY: 170 }] });
    const downMove = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.defineProperty(downMove, "touches", {
      value: [{ clientX: 100, clientY: 340 }],
    });
    content.dispatchEvent(downMove);
    fireEvent.touchEnd(content);

    expect(downMove.defaultPrevented).toBe(false);
    expect(panel.style.transform).toBe("");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes when swiped down from the grab handle even if the panel is scrolled down", () => {
    const onClose = vi.fn<() => void>();

    render(
      <BottomSheetDialog isOpen ariaLabel="Eventos extraídos" onClose={onClose}>
        <div>Lista de eventos</div>
      </BottomSheetDialog>,
    );

    const panel = screen.getByTestId("bottom-sheet-panel");
    const handle = panel.querySelector("[data-sheet-drag-handle]");
    expect(handle).not.toBeNull();
    setScrollTop(panel, 180);

    fireEvent.touchStart(handle!, { touches: [{ clientX: 100, clientY: 40 }] });
    const moveEvent = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.defineProperty(moveEvent, "touches", {
      value: [{ clientX: 100, clientY: 160 }],
    });
    handle!.dispatchEvent(moveEvent);
    fireEvent.touchEnd(handle!);

    expect(moveEvent.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close when released below the dismiss threshold", () => {
    const onClose = vi.fn<() => void>();

    render(
      <BottomSheetDialog isOpen ariaLabel="Eventos extraídos" onClose={onClose}>
        <div>Lista de eventos</div>
      </BottomSheetDialog>,
    );

    const panel = screen.getByTestId("bottom-sheet-panel");
    const content = screen.getByText("Lista de eventos");
    setScrollTop(panel, 0);

    fireEvent.touchStart(content, { touches: [{ clientX: 100, clientY: 100 }] });
    // Simulate a slow drag so velocity flick threshold does not trigger
    const nowSpy = vi.spyOn(Date, "now");
    nowSpy.mockReturnValue(1000);
    fireEvent.touchStart(content, { touches: [{ clientX: 100, clientY: 100 }] });
    nowSpy.mockReturnValue(2000);
    fireEvent.touchMove(content, { touches: [{ clientX: 100, clientY: 150 }] });
    fireEvent.touchEnd(content);
    nowSpy.mockRestore();

    expect(onClose).not.toHaveBeenCalled();
  });
});
