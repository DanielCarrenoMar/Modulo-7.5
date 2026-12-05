import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import * as dbModule from "../../lib/storage/db.ts";
import { authenticateWithPat } from "../../test/helpers.ts";

const dbExports = dbModule as Record<string, unknown>;

describe("S4: Custom calendar events (zero legacy) and manual event creation in CalendarPage", () => {
  it("uses custom event storage helpers in IndexedDB without legacy aiEvaluation helpers", () => {
    expect(typeof dbExports.getStoredCustomEvents).toBe("function");
    expect(typeof dbExports.saveCustomEvents).toBe("function");
    expect(typeof dbExports.deleteCustomEvent).toBe("function");

    // Zero legacy helpers allowed
    expect("getStoredAiEvaluations" in dbExports).toBe(false);
    expect("saveAiEvaluations" in dbExports).toBe(false);
    expect("deleteAiEvaluation" in dbExports).toBe(false);
  });

  it("opens manual event creation modal in CalendarPage, validates fields, and saves custom event", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /calendario/i }));

    const createButton = await screen.findByRole("button", {
      name: /crear evento|nuevo evento|agregar evento/i,
    });
    await user.click(createButton);

    const dialog = await screen.findByRole("dialog");

    // Required fields: title and date; optional: description, weightPercent (0-100), course
    const titleInput = within(dialog).getByLabelText(/título/i);
    const descriptionInput = within(dialog).getByLabelText(/descripción/i);
    const dateInput = within(dialog).getByLabelText(/fecha/i);
    const weightInput = within(dialog).getByLabelText(/porcentaje|peso/i);
    const courseSelect = within(dialog).getByLabelText(/materia/i);

    // Invalid weight (> 100) should block submission
    await user.type(titleInput, "Taller Presencial");
    await user.type(dateInput, "2026-12-15");
    await user.type(weightInput, "150");
    await user.click(within(dialog).getByRole("button", { name: /guardar|crear/i }));
    expect(screen.queryByText("Taller Presencial")).not.toBeInTheDocument();

    // Valid submission
    await user.clear(weightInput);
    await user.type(weightInput, "20");
    await user.type(descriptionInput, "Llevar laptop y guía impresa");
    await user.selectOptions(courseSelect, "101");

    await user.click(within(dialog).getByRole("button", { name: /guardar|crear/i }));

    expect(await screen.findByText("Taller Presencial")).toBeInTheDocument();
    expect(screen.getByText(/20%/)).toBeInTheDocument();

    // Verify stored as custom event in IndexedDB
    const getStoredCustomEvents = dbExports.getStoredCustomEvents as () => Promise<
      Array<{
        title: string;
        weightPercent: number | null;
        description?: string;
        courseId?: number;
      }>
    >;
    const saved = await getStoredCustomEvents();
    expect(
      saved.some(
        (event) =>
          event.title === "Taller Presencial" &&
          event.weightPercent === 20 &&
          event.description === "Llevar laptop y guía impresa" &&
          event.courseId === 101,
      ),
    ).toBe(true);
  });
});
