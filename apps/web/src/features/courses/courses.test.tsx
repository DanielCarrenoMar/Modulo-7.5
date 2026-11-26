import { fixtureCourses } from "@modulo7/shared/fixtures";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { authenticateWithPat, createDeferred, getLinkOrButton } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

function findFavoriteButtonForCourse(courseName: string): HTMLButtonElement {
  const titleNode = screen.getByText(courseName);
  let current: HTMLElement | null = titleNode.parentElement;

  while (current && current !== document.body) {
    const buttons = Array.from(current.querySelectorAll("button")).filter((btn) => {
      const label = `${btn.textContent ?? ""} ${btn.getAttribute("aria-label") ?? ""}`;
      return /favorit/i.test(label) || btn.hasAttribute("aria-pressed");
    });
    if (buttons.length === 1 && buttons[0]) {
      return buttons[0];
    }
    current = current.parentElement;
  }

  throw Error(`Could not locate unique favorite toggle button for course "${courseName}"`);
}

describe("courses dashboard and optimistic favorites synchronization", () => {
  it("shows only favorite courses by default and forwards Authorization Bearer token", async () => {
    const user = userEvent.setup();
    const seenAuthHeaders: Array<string | null> = [];
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", ({ request }) => {
        seenAuthHeaders.push(request.headers.get("Authorization"));
        return HttpResponse.json(fixtureCourses.filter((course) => course.is_favorite));
      }),
    );

    await authenticateWithPat(user, "pat-courses-check");

    expect(seenAuthHeaders).toContain("Bearer pat-courses-check");
    expect(screen.getByText("Ingeniería de Software II")).toBeInTheDocument();
    expect(screen.getByText("Sistemas Distribuidos")).toBeInTheDocument();
    expect(screen.queryByText("Bases de Datos I (Semestre Pasado)")).not.toBeInTheDocument();
  });

  it("allows navigating to 'Todas las materias' and toggling a favorite optimistically", async () => {
    const user = userEvent.setup();
    const deferred = createDeferred<Response>();
    let favoritesList = fixtureCourses.filter((course) => course.is_favorite);
    let postAuthHeader: string | null = null;

    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () =>
        HttpResponse.json(favoritesList),
      ),
      http.post("*/canvas/api/v1/users/self/favorites/courses/99", ({ request }) => {
        postAuthHeader = request.headers.get("Authorization");
        const addedCourse = fixtureCourses.find((course) => course.id === 99);
        if (addedCourse) {
          favoritesList = [...favoritesList, { ...addedCourse, is_favorite: true }];
        }
        return deferred.promise;
      }),
    );

    await authenticateWithPat(user, "pat-fav-opt");
    await user.click(getLinkOrButton(/todas las materias/i));

    expect(await screen.findByText("Bases de Datos I (Semestre Pasado)")).toBeInTheDocument();

    const favButtonBefore = findFavoriteButtonForCourse("Bases de Datos I (Semestre Pasado)");
    expect(favButtonBefore).toHaveAttribute("aria-pressed", "false");

    await user.click(favButtonBefore);

    await waitFor(() => {
      expect(findFavoriteButtonForCourse("Bases de Datos I (Semestre Pasado)")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
    expect(postAuthHeader).toBe("Bearer pat-fav-opt");

    deferred.resolve(
      HttpResponse.json({
        ...fixtureCourses.find((course) => course.id === 99),
        is_favorite: true,
      }),
    );

    await waitFor(() => {
      expect(findFavoriteButtonForCourse("Bases de Datos I (Semestre Pasado)")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
  });

  it("rolls back optimistic unfavorite and shows an error message when DELETE fails", async () => {
    const user = userEvent.setup();
    const deferred = createDeferred<Response>();

    mswServer.use(
      http.delete("*/canvas/api/v1/users/self/favorites/courses/102", () => deferred.promise),
    );

    await authenticateWithPat(user, "pat-fav-rollback");
    await user.click(getLinkOrButton(/todas las materias/i));

    await screen.findByText("Sistemas Distribuidos");
    const toggle102 = findFavoriteButtonForCourse("Sistemas Distribuidos");
    expect(toggle102).toHaveAttribute("aria-pressed", "true");

    await user.click(toggle102);

    await waitFor(() => {
      expect(findFavoriteButtonForCourse("Sistemas Distribuidos")).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    });

    deferred.resolve(HttpResponse.json({ errors: [{ message: "Server error" }] }, { status: 500 }));

    await waitFor(() => {
      expect(findFavoriteButtonForCourse("Sistemas Distribuidos")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
    expect(screen.getByText(/error|no se pudo|favorit/i)).toBeInTheDocument();
  });
});
