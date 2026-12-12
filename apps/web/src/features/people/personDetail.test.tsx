import { fixtureProfile } from "@modulo7/shared/fixtures";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("Person detail page and deduplicated people in global search", () => {
  it("deduplicates a person enrolled in multiple courses in global search, opens /people/:personId, lists shared courses, and opens chat", async () => {
    const user = userEvent.setup();

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/users", () =>
        HttpResponse.json([
          {
            id: 5001,
            name: "Sofía Herrera",
            email: "sherrera@est.ucab.edu.ve",
            enrollments: [{ type: "StudentEnrollment" }],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/102/users", () =>
        HttpResponse.json([
          {
            id: 5001,
            name: "Sofía Herrera",
            email: "sherrera@est.ucab.edu.ve",
            enrollments: [{ type: "TaEnrollment" }],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/conversations", () => HttpResponse.json([])),
    );

    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /buscar/i }));
    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });
    await user.type(searchInput, "Sofía Herrera");

    // Appears only once in global search despite being in 2 courses
    const matches = await screen.findAllByText("Sofía Herrera");
    expect(matches).toHaveLength(1);
    expect(screen.getByText(/Personas \(1\)/i)).toBeInTheDocument();

    const personLink = matches[0]!.closest("a");
    expect(personLink).toHaveAttribute("href", "/people/5001");

    await user.click(personLink!);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Sofía Herrera" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Cursos en común \(2\)/i)).toBeInTheDocument();
    expect(screen.getByText("Ingeniería de Software II")).toBeInTheDocument();
    expect(screen.getByText("Sistemas Distribuidos")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /escribir mensaje/i }));
    expect(
      await screen.findByText(/Envía un mensaje para iniciar la conversación con Sofía Herrera/i),
    ).toBeInTheDocument();
  });

  it("keeps a deduplicated person searchable when filtering by any of their courses and opens existing 1-on-1 conversation", async () => {
    const user = userEvent.setup();

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/users", () =>
        HttpResponse.json([
          {
            id: 5002,
            name: "Mateo Rivas",
            email: "mrivas@est.ucab.edu.ve",
            enrollments: [{ type: "StudentEnrollment" }],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/102/users", () =>
        HttpResponse.json([
          {
            id: 5002,
            name: "Mateo Rivas",
            email: "mrivas@est.ucab.edu.ve",
            enrollments: [{ type: "StudentEnrollment" }],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/conversations", () =>
        HttpResponse.json([
          {
            id: 888,
            subject: "Proyecto",
            workflow_state: "read",
            last_message: "Nos vemos en clase",
            last_message_at: "2026-10-01T12:00:00Z",
            participants: [
              { id: fixtureProfile.id, name: fixtureProfile.name },
              { id: 5002, name: "Mateo Rivas" },
            ],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/conversations/888", () =>
        HttpResponse.json({
          id: 888,
          subject: "Proyecto",
          workflow_state: "read",
          participants: [
            { id: fixtureProfile.id, name: fixtureProfile.name },
            { id: 5002, name: "Mateo Rivas" },
          ],
          messages: [
            {
              id: 1,
              created_at: "2026-10-01T12:00:00Z",
              body: "Nos vemos en clase",
              author_id: 5002,
            },
          ],
        }),
      ),
    );

    await authenticateWithPat(user);

    // Filter global search by course 102 ("Sistemas Distribuidos")
    await user.click(screen.getByRole("link", { name: /Sistemas Distribuidos/i }));
    const header = screen.getByRole("banner");
    await user.click(within(header).getByRole("link", { name: /buscar/i }));

    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });
    await user.type(searchInput, "Mateo Rivas");

    const match = await screen.findByText("Mateo Rivas");
    await user.click(match.closest("a")!);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Mateo Rivas" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /escribir mensaje/i }));
    expect(await screen.findByText("Nos vemos en clase")).toBeInTheDocument();
  });
});
