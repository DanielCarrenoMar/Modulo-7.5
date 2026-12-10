import { fixtureCourses } from "@modulo7/shared/fixtures";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import {
  getPendingDashboardPositions,
  getStoredAllCourses,
  getStoredFavoriteCourses,
  saveAllCourses,
  saveFavoriteCourses,
} from "../../lib/storage/db.ts";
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
    expect(await screen.findByText("Sistemas Distribuidos")).toBeInTheDocument();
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

  it("renders blocks view with course photos by default and lets the user switch to list view with left color bars from settings", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user, "pat-view-mode");

    expect(screen.getByTestId("courses-blocks-view")).toBeInTheDocument();
    expect(screen.queryByTestId("courses-list-view")).not.toBeInTheDocument();

    const coursePhoto = screen.getByRole("img", { name: "Ingeniería de Software II" });
    expect(coursePhoto).toHaveAttribute(
      "src",
      "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg",
    );

    await waitFor(() => {
      expect(screen.getByTestId("course-block-header-102")).toHaveStyle({
        backgroundColor: "rgb(194, 94, 0)",
      });
    });

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /apariencia/i }));
    const blocksButton = screen.getByRole("button", { name: /bloques/i });
    const listButton = screen.getByRole("button", { name: /lista/i });
    expect(blocksButton).toHaveAttribute("aria-pressed", "true");
    expect(listButton).toHaveAttribute("aria-pressed", "false");

    await user.click(listButton);
    expect(listButton).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("link", { name: /inicio|materias/i }));
    expect(await screen.findByTestId("courses-list-view")).toBeInTheDocument();
    expect(screen.queryByTestId("courses-blocks-view")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId("course-color-bar-101")).toHaveStyle({
        backgroundColor: "rgb(42, 127, 98)",
      });
      expect(screen.getByTestId("course-color-bar-102")).toHaveStyle({
        backgroundColor: "rgb(194, 94, 0)",
      });
    });

    firstRender.unmount();
    render(<App />);
    expect(await screen.findByTestId("courses-list-view")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /apariencia/i }));
    await user.click(screen.getByRole("button", { name: /bloques/i }));
    await user.click(screen.getByRole("link", { name: /inicio|materias/i }));
    expect(await screen.findByTestId("courses-blocks-view")).toBeInTheDocument();
  });

  it("preserves Canvas course order in IndexedDB across reloads for favorites and all courses", async () => {
    const favoritesReversed = [...fixtureCourses.filter((c) => c.is_favorite)].reverse();
    const allReversed = [...fixtureCourses].reverse();

    await saveFavoriteCourses(favoritesReversed);
    await saveAllCourses(allReversed);

    const storedFavorites = await getStoredFavoriteCourses();
    const storedAll = await getStoredAllCourses();

    expect(storedFavorites.map((c) => c.id)).toEqual(favoritesReversed.map((c) => c.id));
    expect(storedAll.map((c) => c.id)).toEqual(allReversed.map((c) => c.id));

    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () =>
        HttpResponse.json(favoritesReversed),
      ),
    );

    const firstRender = await authenticateWithPat(user, "pat-course-order");
    const listBeforeReload = await screen.findByTestId("courses-blocks-view");
    const itemsBefore = Array.from(listBeforeReload.querySelectorAll("li")).map(
      (li) => li.textContent ?? "",
    );
    expect(itemsBefore[0]).toContain(favoritesReversed[0]?.name);
    expect(itemsBefore[1]).toContain(favoritesReversed[1]?.name);

    firstRender.unmount();
    render(<App />);

    const listAfterReload = await screen.findByTestId("courses-blocks-view");
    const itemsAfter = Array.from(listAfterReload.querySelectorAll("li")).map(
      (li) => li.textContent ?? "",
    );
    expect(itemsAfter[0]).toContain(favoritesReversed[0]?.name);
    expect(itemsAfter[1]).toContain(favoritesReversed[1]?.name);
  });

  it("preserves Canvas course order in db.meta across cached loads and updates when Canvas order changes", async () => {
    const user = userEvent.setup();
    const byId = new Map(fixtureCourses.map((course) => [course.id, course]));
    const initialOrder = [byId.get(102)!, byId.get(99)!, byId.get(101)!];
    const updatedOrder = [byId.get(101)!, byId.get(102)!, byId.get(99)!];

    await saveAllCourses(initialOrder);
    const storedInitial = await getStoredAllCourses();
    expect(storedInitial.map((course) => course.id)).toEqual([102, 99, 101]);

    const deferredRefresh = createDeferred<Response>();
    mswServer.use(http.get("*/canvas/api/v1/courses", () => deferredRefresh.promise));

    await authenticateWithPat(user, "pat-course-order");
    await user.click(getLinkOrButton(/todas las materias/i));

    await screen.findByText("Sistemas Distribuidos");
    const getRenderedCourseNames = () =>
      screen
        .getAllByRole("link")
        .filter((link) => /\/courses\/\d+$/.test(link.getAttribute("href") ?? ""))
        .map((link) => link.querySelector("p")?.textContent);

    expect(getRenderedCourseNames()).toEqual([
      "Sistemas Distribuidos",
      "Bases de Datos I (Semestre Pasado)",
      "Ingeniería de Software II",
    ]);

    deferredRefresh.resolve(HttpResponse.json(updatedOrder));

    await waitFor(() => {
      expect(getRenderedCourseNames()).toEqual([
        "Ingeniería de Software II",
        "Sistemas Distribuidos",
        "Bases de Datos I (Semestre Pasado)",
      ]);
    });

    const storedUpdated = await getStoredAllCourses();
    expect(storedUpdated.map((course) => course.id)).toEqual([101, 102, 99]);
  });

  it("orders favorite courses using Canvas dashboard_positions and syncs reorders via PUT", async () => {
    const user = userEvent.setup();
    const favorites = fixtureCourses.filter((c) => c.is_favorite);
    const first = favorites[0]!;
    const second = favorites[1]!;
    let putPayload: { dashboard_positions?: Record<string, number> } | null = null;

    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () =>
        HttpResponse.json([first, second]),
      ),
      http.get("*/canvas/api/v1/users/self/dashboard_positions", () =>
        HttpResponse.json({
          dashboard_positions: {
            [`course_${second.id}`]: 0,
            [`course_${first.id}`]: 1,
          },
        }),
      ),
      http.put("*/canvas/api/v1/users/self/dashboard_positions", async ({ request }) => {
        putPayload = (await request.json()) as { dashboard_positions?: Record<string, number> };
        return HttpResponse.json(putPayload);
      }),
    );

    await authenticateWithPat(user, "pat-dashboard-positions");
    await screen.findByText(second.name);

    const getDashboardItems = () =>
      screen
        .getAllByTestId(/^course-item-\d+$/)
        .map((node) => node.getAttribute("data-testid"));

    expect(getDashboardItems()).toEqual([
      `course-item-${second.id}`,
      `course-item-${first.id}`,
    ]);

    await user.click(screen.getByRole("button", { name: /ordenar materias/i }));
    await user.click(screen.getByRole("button", { name: new RegExp(`mover ${first.name} antes`, "i") }));

    await waitFor(() => {
      expect(getDashboardItems()).toEqual([
        `course-item-${first.id}`,
        `course-item-${second.id}`,
      ]);
    });

    await waitFor(() => {
      expect(putPayload).toEqual({
        dashboard_positions: {
          [`course_${first.id}`]: 0,
          [`course_${second.id}`]: 1,
        },
      });
    });

    const stored = await getStoredFavoriteCourses();
    expect(stored.map((c) => c.id)).toEqual([first.id, second.id]);
    expect(await getPendingDashboardPositions()).toBeNull();
  });

  it("persists offline reorder locally and keeps local order over conflicting remote order on reconnect", async () => {
    const user = userEvent.setup();
    const favorites = fixtureCourses.filter((c) => c.is_favorite);
    const first = favorites[0]!;
    const second = favorites[1]!;
    let syncedRemotePositions: Record<string, number> | null = null;

    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () =>
        HttpResponse.json([first, second]),
      ),
      http.get("*/canvas/api/v1/users/self/dashboard_positions", () =>
        HttpResponse.json({
          dashboard_positions: {
            [`course_${first.id}`]: 0,
            [`course_${second.id}`]: 1,
          },
        }),
      ),
      http.put("*/canvas/api/v1/users/self/dashboard_positions", async ({ request }) => {
        const body = (await request.json()) as { dashboard_positions: Record<string, number> };
        syncedRemotePositions = body.dashboard_positions;
        return HttpResponse.json({ dashboard_positions: syncedRemotePositions });
      }),
    );

    const firstRender = await authenticateWithPat(user, "pat-offline-order");
    await screen.findByText(first.name);

    const getDashboardItems = () =>
      screen
        .getAllByTestId(/^course-item-\d+$/)
        .map((node) => node.getAttribute("data-testid"));

    expect(getDashboardItems()).toEqual([
      `course-item-${first.id}`,
      `course-item-${second.id}`,
    ]);

    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    window.dispatchEvent(new Event("offline"));

    await user.click(screen.getByRole("button", { name: /ordenar materias/i }));
    await user.click(
      screen.getByRole("button", { name: new RegExp(`mover ${second.name} antes`, "i") }),
    );

    await waitFor(() => {
      expect(getDashboardItems()).toEqual([
        `course-item-${second.id}`,
        `course-item-${first.id}`,
      ]);
    });

    const pending = await getPendingDashboardPositions();
    expect(pending?.positions).toEqual({
      [`course_${second.id}`]: 0,
      [`course_${first.id}`]: 1,
    });
    expect(syncedRemotePositions).toBeNull();

    firstRender.unmount();

    // Reconnect and simulate conflicting remote order (first before second)
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    window.dispatchEvent(new Event("online"));

    render(<App />);
    await screen.findByText(second.name);

    await waitFor(() => {
      expect(syncedRemotePositions).toEqual({
        [`course_${second.id}`]: 0,
        [`course_${first.id}`]: 1,
      });
    });

    await waitFor(async () => {
      expect(await getPendingDashboardPositions()).toBeNull();
    });
    expect(getDashboardItems()).toEqual([
      `course-item-${second.id}`,
      `course-item-${first.id}`,
    ]);
  });
});
