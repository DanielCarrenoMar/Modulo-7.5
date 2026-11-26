import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App.tsx";

describe("@modulo7/web foundations", () => {
  it("renders the modulo 7.5 brand name and logo", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "modulo 7.5" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Logo de modulo 7.5" })).toBeInTheDocument();
  });
});
