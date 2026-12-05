import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastViewport } from "../../ui/toast/ToastViewport.tsx";
import { clearToasts, getErrorMessage, toast } from "./toastStore.ts";

describe("unified toast system", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearToasts();
  });

  afterEach(() => {
    clearToasts();
    vi.useRealTimers();
  });

  it("renders error toasts with alert semantics and responsive mobile/desktop classes", () => {
    render(<ToastViewport />);

    expect(screen.queryByTestId("toast-viewport")).not.toBeInTheDocument();

    act(() => {
      toast.error("No se pudo guardar el cambio.", { title: "Error de red" });
    });

    const viewport = screen.getByTestId("toast-viewport");
    expect(viewport.className).toContain("top-[max(0.75rem,env(safe-area-inset-top))]");
    expect(viewport.className).toContain("lg:right-6");
    expect(viewport.className).toContain("lg:bottom-6");

    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("aria-live", "assertive");
    expect(alert).toHaveTextContent("Error de red");
    expect(alert).toHaveTextContent("No se pudo guardar el cambio.");
  });

  it("deduplicates identical active error messages and caps visible stack to 3", () => {
    render(<ToastViewport />);

    act(() => {
      toast.error("Fallo duplicado");
      toast.error("Fallo duplicado");
    });
    expect(screen.getAllByRole("alert")).toHaveLength(1);

    act(() => {
      toast.error("Error 2");
      toast.error("Error 3");
      toast.error("Error 4");
    });

    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(3);
    expect(screen.queryByText("Fallo duplicado")).not.toBeInTheDocument();
    expect(screen.getByText("Error 2")).toBeInTheDocument();
    expect(screen.getByText("Error 3")).toBeInTheDocument();
    expect(screen.getByText("Error 4")).toBeInTheDocument();
  });

  it("auto-dismisses after durationMs, pauses on hover/focus, and supports manual/Escape dismiss", () => {
    render(<ToastViewport />);

    act(() => {
      toast.error("Error temporal", { durationMs: 4000 });
    });

    const alert = screen.getByRole("alert");
    fireEvent.mouseEnter(alert);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.mouseLeave(alert);
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    act(() => {
      toast.error("Error con acción", {
        durationMs: 0,
        action: { label: "Reintentar", onClick: vi.fn<() => void>() },
      });
    });
    fireEvent.keyDown(screen.getByRole("alert"), { key: "Escape" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    act(() => {
      toast.error("Error con botón");
    });
    fireEvent.click(screen.getByRole("button", { name: "Cerrar mensaje" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("invokes action callback and dismisses the toast", () => {
    const onRetry = vi.fn<() => void>();
    render(<ToastViewport />);

    act(() => {
      toast.error("Falló la descarga", {
        action: { label: "Reintentar", onClick: onRetry },
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("normalizes unknown errors via getErrorMessage", () => {
    expect(getErrorMessage(new Error("Detalle técnico"), "Fallback")).toBe("Detalle técnico");
    expect(getErrorMessage("Mensaje directo", "Fallback")).toBe("Mensaje directo");
    expect(getErrorMessage({ code: 500 }, "Fallback")).toBe("Fallback");
  });
});
