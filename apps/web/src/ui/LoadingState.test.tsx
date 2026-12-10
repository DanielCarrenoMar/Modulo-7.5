import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LoadingState, MinimalSpinner } from "./LoadingState.tsx";

describe("LoadingState", () => {
  it("renders a minimalist spinner with accessible status role and optional label", () => {
    const { container } = render(<LoadingState label="Cargando materias favoritas..." />);

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Cargando materias favoritas...");
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveClass("animate-spin");
  });

  it("supports compact inline layout and standalone MinimalSpinner", () => {
    const { container } = render(
      <>
        <LoadingState compact label="Cargando mensajes..." />
        <MinimalSpinner size="sm" />
      </>,
    );

    expect(screen.getByRole("status")).toHaveTextContent("Cargando mensajes...");
    expect(container.querySelectorAll("svg")).toHaveLength(2);
  });
});
