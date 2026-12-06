import { fixtureAssignmentsByCourse } from "@modulo7/shared/fixtures";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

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

  it("groups activity entries by day with 'Hoy' and day-number headings", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-03T18:00:00Z"));
    try {
      const baseAssignments = fixtureAssignmentsByCourse[101] ?? [];
      const first = baseAssignments[0];
      const second = baseAssignments[1];
      if (!first || !second) {
        throw new Error("Expected fixture assignments for course 101");
      }

      mswServer.use(
        http.get("*/canvas/api/v1/courses/101/assignments", () =>
          HttpResponse.json([
            {
              ...first,
              submission: {
                ...first.submission,
                workflow_state: "graded",
                score: 88,
                graded_at: "2026-12-03T15:00:00Z",
              },
            },
            {
              ...second,
              name: "Entrega anterior",
              submission: {
                id: 99002,
                assignment_id: second.id,
                workflow_state: "graded",
                score: 16,
                graded_at: "2026-11-28T16:00:00Z",
              },
            },
          ]),
        ),
      );

      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /novedades/i }));

      expect(await screen.findByRole("heading", { name: /^hoy$/i })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: /^28 de noviembre$/i })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders app updates in Markdown grouped chronologically by day", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-06T18:00:00Z"));
    try {
      mswServer.use(
        http.get("*/app-updates", () =>
          HttpResponse.json({
            updates: [
              {
                id: 10,
                title: "Actualización de Novedades",
                contentMarkdown:
                  "Se incluyeron **cambios de la app**:\n- Soporte *Markdown*\n- [Ver guía](https://modulo7.ucab.edu.ve)",
                publishedAt: "2026-12-06T14:00:00.000Z",
                createdAt: "2026-12-06T14:00:00.000Z",
              },
            ],
          }),
        ),
      );

      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /novedades/i }));

      expect(await screen.findByText("Actualización de Novedades")).toBeInTheDocument();
      expect(screen.getByText("Novedad de la app")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: /^hoy$/i })).toBeInTheDocument();

      const strongText = screen.getByText("cambios de la app");
      expect(strongText.tagName).toBe("STRONG");
      expect(screen.getByText("Markdown").tagName).toBe("EM");
      expect(screen.getByRole("link", { name: /ver guía/i })).toHaveAttribute(
        "href",
        "https://modulo7.ucab.edu.ve/",
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
