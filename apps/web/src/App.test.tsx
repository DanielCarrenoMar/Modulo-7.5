import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App.tsx";

describe("@modulo7/web foundations", () => {
  it("renders the Módulo 7 brand name and logo", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "Módulo 7" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Logo de Módulo 7" })).toBeInTheDocument();
  });
});
