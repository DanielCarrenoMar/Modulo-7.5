import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("deadlines calendar and default calendar integration", () => {
  it("hides assignments that expired more than one week ago", async () => {
    const user = userEvent.setup();
    const dayMs = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const eightDaysAgoIso = (Reflect.construct(Date, [now - 8 * dayMs]) as Date).toISOString();
    const threeDaysAgoIso = (Reflect.construct(Date, [now - 3 * dayMs]) as Date).toISOString();
    const inTwoDaysIso = (Reflect.construct(Date, [now + 2 * dayMs]) as Date).toISOString();

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () =>
        HttpResponse.json([
          {
            id: 9811,
            course_id: 101,
            name: "Tarea vencida hace más de una semana",
            description: null,
            due_at: eightDaysAgoIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9811",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
          {
            id: 9812,
            course_id: 101,
            name: "Tarea vencida hace 3 días",
            description: null,
            due_at: threeDaysAgoIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9812",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
          {
            id: 9813,
            course_id: 101,
            name: "Tarea próxima",
            description: null,
            due_at: inTwoDaysIso,
            points_possible: 20,
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9813",
            updated_at: "2026-11-10T00:00:00Z",
            published: true,
          },
        ]),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    await screen.findByText("Tarea vencida hace 3 días");
    expect(screen.getByText("Tarea próxima")).toBeInTheDocument();
    expect(screen.queryByText("Tarea vencida hace más de una semana")).not.toBeInTheDocument();
  });
});
