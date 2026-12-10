import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PullToRefresh } from "./PullToRefresh.tsx";

function setWindowScrollY(value: number) {
  Object.defineProperty(window, "scrollY", {
    configurable: true,
    value,
    writable: true,
  });
  Object.defineProperty(document.documentElement, "scrollTop", {
    configurable: true,
    value,
    writable: true,
  });
}

describe("PullToRefresh", () => {
  beforeEach(() => {
    setWindowScrollY(0);
  });

  afterEach(() => {
    setWindowScrollY(0);
  });

  it("triggers onRefresh when pulled past threshold at top of page", async () => {
    let resolveRefresh!: () => void;
    const onRefresh = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    render(
      <PullToRefresh onRefresh={onRefresh}>
        <div>Contenido de prueba</div>
      </PullToRefresh>,
    );

    const content = screen.getByText("Contenido de prueba");

    fireEvent.touchStart(content, { touches: [{ clientX: 50, clientY: 100 }] });
    fireEvent.touchMove(content, { touches: [{ clientX: 52, clientY: 160 }] });
    expect(screen.getByText("Desliza para sincronizar")).toBeInTheDocument();

    fireEvent.touchMove(content, { touches: [{ clientX: 52, clientY: 270 }] });
    expect(screen.getByText("Suelta para sincronizar")).toBeInTheDocument();

    fireEvent.touchEnd(content);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Sincronizando...");

    await act(async () => {
      resolveRefresh();
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("does not trigger onRefresh when released below threshold", () => {
    const onRefresh = vi.fn<() => void>();

    render(
      <PullToRefresh onRefresh={onRefresh}>
        <div>Contenido</div>
      </PullToRefresh>,
    );

    const content = screen.getByText("Contenido");
    fireEvent.touchStart(content, { touches: [{ clientX: 50, clientY: 100 }] });
    fireEvent.touchMove(content, { touches: [{ clientX: 50, clientY: 140 }] });
    fireEvent.touchEnd(content);

    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("does not trigger onRefresh when page is scrolled down", () => {
    setWindowScrollY(120);
    const onRefresh = vi.fn<() => void>();

    render(
      <PullToRefresh onRefresh={onRefresh}>
        <div>Contenido</div>
      </PullToRefresh>,
    );

    const content = screen.getByText("Contenido");
    fireEvent.touchStart(content, { touches: [{ clientX: 50, clientY: 100 }] });
    fireEvent.touchMove(content, { touches: [{ clientX: 50, clientY: 300 }] });
    fireEvent.touchEnd(content);

    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("does not trigger onRefresh on horizontal swipes", () => {
    const onRefresh = vi.fn<() => void>();

    render(
      <PullToRefresh onRefresh={onRefresh}>
        <div>Contenido</div>
      </PullToRefresh>,
    );

    const content = screen.getByText("Contenido");
    fireEvent.touchStart(content, { touches: [{ clientX: 150, clientY: 100 }] });
    fireEvent.touchMove(content, { touches: [{ clientX: 50, clientY: 115 }] });
    fireEvent.touchMove(content, { touches: [{ clientX: 20, clientY: 280 }] });
    fireEvent.touchEnd(content);

    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("does not trigger onRefresh when disabled", () => {
    const onRefresh = vi.fn<() => void>();

    render(
      <PullToRefresh onRefresh={onRefresh} disabled>
        <div>Contenido</div>
      </PullToRefresh>,
    );

    const content = screen.getByText("Contenido");
    fireEvent.touchStart(content, { touches: [{ clientX: 50, clientY: 100 }] });
    fireEvent.touchMove(content, { touches: [{ clientX: 50, clientY: 280 }] });
    fireEvent.touchEnd(content);

    expect(onRefresh).not.toHaveBeenCalled();
  });
});
