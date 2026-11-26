import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";

describe("activity feed with base-20 grades and score statistics", () => {
  it("displays graded assignments in base 20 with converted score_statistics and avoids NaN or Infinity", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /novedades/i }));

    expect(await screen.findByText("Entrega 1: Documento de Requisitos")).toBeInTheDocument();
    expect(screen.getByText(/17\.50\s*\/\s*20/)).toBeInTheDocument();

    const pageText = document.body.textContent ?? "";
    expect(pageText).toContain("15.20");
    expect(pageText).toContain("9.00");
    expect(pageText).toContain("19.60");
    expect(pageText).not.toContain("NaN");
    expect(pageText).not.toContain("Infinity");
  });
});
