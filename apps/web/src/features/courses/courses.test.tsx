import { fixtureCourses } from "@modulo7/shared/fixtures";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import {
  buildDashboardPositionsMap,
  getStoredFavoriteCourses,
  saveAllCourses,
  saveDashboardPositions,
  saveFavoriteCourses,
} from "../../lib/sync/db.ts";
import { authenticateWithPat, createDeferred } from "../../test/helpers.ts";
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

async function longPressAndDragCourse(sourceCourseId: number, targetCourseId: number) {
  const sourceItem = screen.getByTestId(`course-item-${sourceCourseId}`);
  const targetItem = screen.getByTestId(`course-item-${targetCourseId}`);

  sourceItem.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;

  targetItem.getBoundingClientRect = () =>
    ({
      left: 120,
      top: 0,
      right: 220,
      bottom: 100,
      width: 100,
      height: 100,
      x: 120,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;

  fireEvent.pointerDown(sourceItem, {
    pointerId: 1,
    pointerType: "touch",
    button: 0,
    clientX: 50,
    clientY: 50,
  });

  // Short hold should not activate dragging yet
  expect(sourceItem).not.toHaveAttribute("data-dragging", "true");

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });

  expect(sourceItem).toHaveAttribute("data-dragging", "true");

  fireEvent.pointerMove(window, {
    pointerId: 1,
    pointerType: "touch",
    clientX: 160,
    clientY: 50,
  });

  fireEvent.pointerUp(window, {
    pointerId: 1,
    pointerType: "touch",
    clientX: 160,
    clientY: 50,
  });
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
    expect(screen.getByRole("button", { name: /^favoritos$/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: /^todos$/i })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByText("Ingeniería de Software II")).toBeInTheDocument();
    expect(await screen.findByText("Sistemas Distribuidos")).toBeInTheDocument();
    expect(screen.queryByText("Bases de Datos I (Semestre Pasado)")).not.toBeInTheDocument();
  });

  it("places 'Favoritos' on the left, 'Todos' on the right, unifies the 'Todos' view with a star indicator on favorites, and toggles favorite from the course 3-dots menu", async () => {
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

    const filterGroup = screen.getByRole("group", { name: /filtrar materias/i });
    const filterButtons = Array.from(filterGroup.querySelectorAll("button"));
    expect(filterButtons.map((btn) => btn.textContent?.trim())).toEqual(["Favoritos", "Todos"]);

    await user.click(screen.getByRole("button", { name: /^todos$/i }));

    expect(screen.getByRole("button", { name: /^todos$/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: /^favoritos$/i })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByTestId("courses-tabs-view")).toBeInTheDocument();
    expect(await screen.findByText("Bases de Datos I (Semestre Pasado)")).toBeInTheDocument();
    expect(screen.getByTestId("favorite-course-indicator-101")).toBeInTheDocument();
    expect(screen.queryByTestId("favorite-course-wrapper-101")).not.toBeInTheDocument();
    expect(screen.queryByTestId("favorite-course-indicator-99")).not.toBeInTheDocument();

    await user.click(screen.getByText("Bases de Datos I (Semestre Pasado)"));

    const moreOptionsButton = await screen.findByRole("button", { name: /más opciones/i });
    expect(screen.queryByRole("link", { name: /novedades/i })).not.toBeInTheDocument();
    await user.click(moreOptionsButton);

    const markFavoriteItem = await screen.findByRole("menuitem", {
      name: /marcar como favorita/i,
    });
    await user.click(markFavoriteItem);

    await waitFor(() => {
      expect(postAuthHeader).toBe("Bearer pat-fav-opt");
    });

    await user.click(moreOptionsButton);
    expect(
      await screen.findByRole("menuitem", { name: /quitar de favoritos/i }),
    ).toBeInTheDocument();

    deferred.resolve(
      HttpResponse.json({
        ...fixtureCourses.find((course) => course.id === 99),
        is_favorite: true,
      }),
    );

    await user.click(screen.getByRole("button", { name: /^volver$/i }));
    await user.click(await screen.findByRole("button", { name: /^todos$/i }));
    expect(await screen.findByTestId("favorite-course-indicator-99")).toBeInTheDocument();
    expect(screen.queryByTestId("favorite-course-wrapper-99")).not.toBeInTheDocument();
  });

  it("rolls back optimistic unfavorite and shows an error message when DELETE fails", async () => {
    const user = userEvent.setup();
    const deferred = createDeferred<Response>();

    mswServer.use(
      http.delete("*/canvas/api/v1/users/self/favorites/courses/102", () => deferred.promise),
    );

    await authenticateWithPat(user, "pat-fav-rollback");
    await user.click(await screen.findByText("Sistemas Distribuidos"));

    const moreOptionsButton = await screen.findByRole("button", { name: /más opciones/i });
    await user.click(moreOptionsButton);
    await user.click(await screen.findByRole("menuitem", { name: /quitar de favoritos/i }));

    await user.click(moreOptionsButton);
    expect(
      await screen.findByRole("menuitem", { name: /marcar como favorita/i }),
    ).toBeInTheDocument();
    await user.click(moreOptionsButton);

    deferred.resolve(HttpResponse.json({ errors: [{ message: "Server error" }] }, { status: 500 }));

    await waitFor(() => {
      expect(screen.getByText(/no se pudo actualizar favoritos/i)).toBeInTheDocument();
    });

    await user.click(moreOptionsButton);
    expect(
      await screen.findByRole("menuitem", { name: /quitar de favoritos/i }),
    ).toBeInTheDocument();
  });

  it("renders tabs (folders) view with course photos by default and lets the user switch between list, tabs, and blocks from settings", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user, "pat-view-mode");

    expect(screen.getByTestId("courses-tabs-view")).toBeInTheDocument();
    expect(screen.queryByTestId("courses-blocks-view")).not.toBeInTheDocument();
    expect(screen.queryByTestId("courses-list-view")).not.toBeInTheDocument();

    const coursePhoto = screen.getByRole("img", { name: "Ingeniería de Software II" });
    expect(coursePhoto).toHaveAttribute(
      "src",
      "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg",
    );

    await waitFor(() => {
      expect(screen.getByTestId("course-tab-frame-102")).toHaveStyle({
        backgroundColor: "rgb(194, 94, 0)",
      });
    });

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /apariencia/i }));
    const blocksButton = screen.getByRole("button", { name: /bloques/i });
    const tabsButtonInitial = screen.getByRole("button", { name: /carpetas/i });
    const listButton = screen.getByRole("button", { name: /filas/i });
    expect(tabsButtonInitial).toHaveAttribute("aria-pressed", "true");
    expect(blocksButton).toHaveAttribute("aria-pressed", "false");
    expect(listButton).toHaveAttribute("aria-pressed", "false");

    await user.click(listButton);
    expect(listButton).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("link", { name: /inicio|materias/i }));
    expect(await screen.findByTestId("courses-list-view")).toBeInTheDocument();
    expect(screen.queryByTestId("courses-tabs-view")).not.toBeInTheDocument();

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
    const tabsButton = screen.getByRole("button", { name: /carpetas/i });
    await user.click(tabsButton);
    expect(tabsButton).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("link", { name: /inicio|materias/i }));
    expect(await screen.findByTestId("courses-tabs-view")).toBeInTheDocument();
    expect(screen.queryByTestId("courses-blocks-view")).not.toBeInTheDocument();
    expect(screen.queryByTestId("courses-list-view")).not.toBeInTheDocument();
    const tabCoursePhoto = screen.getByRole("img", { name: "Ingeniería de Software II" });
    expect(tabCoursePhoto).toHaveAttribute(
      "src",
      "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg",
    );
    expect(screen.queryByRole("img", { name: "Sistemas Distribuidos" })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("course-tab-frame-102")).toHaveStyle({
        backgroundColor: "rgb(194, 94, 0)",
      });
    });

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /apariencia/i }));
    await user.click(screen.getByRole("button", { name: /bloques/i }));
    await user.click(screen.getByRole("link", { name: /inicio|materias/i }));
    expect(await screen.findByTestId("courses-blocks-view")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("course-block-header-102")).toHaveStyle({
        backgroundColor: "rgb(194, 94, 0)",
      });
    });
  });

  it("preserves Canvas course order across reloads for favorites and all courses", async () => {
    const favoritesReversed = [...fixtureCourses.filter((c) => c.is_favorite)].reverse();
    const allReversed = [...fixtureCourses].reverse();

    await saveFavoriteCourses(favoritesReversed);
    await saveAllCourses(allReversed);

    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () =>
        HttpResponse.json(favoritesReversed),
      ),
    );

    const firstRender = await authenticateWithPat(user, "pat-course-order");
    const listBeforeReload = await screen.findByTestId("courses-tabs-view");
    const itemsBefore = Array.from(listBeforeReload.querySelectorAll("li")).map(
      (li) => li.textContent ?? "",
    );
    expect(itemsBefore[0]).toContain(favoritesReversed[0]?.name);
    expect(itemsBefore[1]).toContain(favoritesReversed[1]?.name);

    firstRender.unmount();
    render(<App />);

    const listAfterReload = await screen.findByTestId("courses-tabs-view");
    const itemsAfter = Array.from(listAfterReload.querySelectorAll("li")).map(
      (li) => li.textContent ?? "",
    );
    expect(itemsAfter[0]).toContain(favoritesReversed[0]?.name);
    expect(itemsAfter[1]).toContain(favoritesReversed[1]?.name);
  });

  it("preserves cached Canvas course order and updates when Canvas order changes", async () => {
    const user = userEvent.setup();
    const byId = new Map(fixtureCourses.map((course) => [course.id, course]));
    const initialOrder = [byId.get(102)!, byId.get(99)!, byId.get(101)!];
    const updatedOrder = [byId.get(101)!, byId.get(102)!, byId.get(99)!];

    await saveAllCourses(initialOrder);

    const deferredRefresh = createDeferred<Response>();
    mswServer.use(http.get("*/canvas/api/v1/courses", () => deferredRefresh.promise));

    await authenticateWithPat(user, "pat-course-order");
    await user.click(screen.getByRole("button", { name: /^todos$/i }));

    await screen.findByText("Sistemas Distribuidos");
    const getRenderedCourseTexts = () =>
      screen
        .getAllByRole("link")
        .filter((link) => /\/courses\/\d+$/.test(link.getAttribute("href") ?? ""))
        .map((link) => link.textContent ?? "");

    const initialTexts = getRenderedCourseTexts();
    expect(initialTexts[0]).toContain("Sistemas Distribuidos");
    expect(initialTexts[1]).toContain("Bases de Datos I (Semestre Pasado)");
    expect(initialTexts[2]).toContain("Ingeniería de Software II");

    deferredRefresh.resolve(HttpResponse.json(updatedOrder));

    await waitFor(() => {
      const updatedTexts = getRenderedCourseTexts();
      expect(updatedTexts[0]).toContain("Ingeniería de Software II");
      expect(updatedTexts[1]).toContain("Sistemas Distribuidos");
      expect(updatedTexts[2]).toContain("Bases de Datos I (Semestre Pasado)");
    });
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

    const firstRender = await authenticateWithPat(user, "pat-dashboard-positions");
    await screen.findByText(second.name);

    const getRenderedCourseTexts = () =>
      screen
        .getAllByRole("link")
        .filter((link) => /\/courses\/\d+$/.test(link.getAttribute("href") ?? ""))
        .map((link) => link.textContent ?? "");

    expect(screen.queryByRole("button", { name: /ordenar materias/i })).not.toBeInTheDocument();

    expect(getRenderedCourseTexts()[0]).toContain(second.name);
    expect(getRenderedCourseTexts()[1]).toContain(first.name);

    await longPressAndDragCourse(first.id, second.id);

    await waitFor(() => {
      const updated = getRenderedCourseTexts();
      expect(updated[0]).toContain(first.name);
      expect(updated[1]).toContain(second.name);
    });

    await waitFor(() => {
      expect(putPayload).toEqual({
        dashboard_positions: {
          [`course_${first.id}`]: 0,
          [`course_${second.id}`]: 1,
        },
      });
    });

    firstRender.unmount();

    // Verify reordered list persists across reload
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/dashboard_positions", () =>
        HttpResponse.json(putPayload ?? { dashboard_positions: {} }),
      ),
    );
    render(<App />);
    await screen.findByText(first.name);
    expect(getRenderedCourseTexts()[0]).toContain(first.name);
    expect(getRenderedCourseTexts()[1]).toContain(second.name);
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

    const getRenderedCourseTexts = () =>
      screen
        .getAllByRole("link")
        .filter((link) => /\/courses\/\d+$/.test(link.getAttribute("href") ?? ""))
        .map((link) => link.textContent ?? "");

    expect(getRenderedCourseTexts()[0]).toContain(first.name);
    expect(getRenderedCourseTexts()[1]).toContain(second.name);

    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    window.dispatchEvent(new Event("offline"));

    await longPressAndDragCourse(second.id, first.id);

    await waitFor(() => {
      const reordered = getRenderedCourseTexts();
      expect(reordered[0]).toContain(second.name);
      expect(reordered[1]).toContain(first.name);
    });
    expect(syncedRemotePositions).toBeNull();

    // Reload while still offline: local order must persist
    firstRender.unmount();
    const offlineReload = render(<App />);
    await screen.findByText(second.name);
    expect(getRenderedCourseTexts()[0]).toContain(second.name);
    expect(getRenderedCourseTexts()[1]).toContain(first.name);
    offlineReload.unmount();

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

    expect(getRenderedCourseTexts()[0]).toContain(second.name);
    expect(getRenderedCourseTexts()[1]).toContain(first.name);
  });

  it("prevents touchmove scrolling only after long-press drag activates on mobile", async () => {
    const favorites = fixtureCourses.filter((course) => course.is_favorite);
    const first = favorites[0]!;
    const second = favorites[1]!;

    mswServer.use(
      http.put("*/canvas/api/v1/users/self/dashboard_positions", () =>
        HttpResponse.json({
          dashboard_positions: {
            [`course_${first.id}`]: 0,
            [`course_${second.id}`]: 1,
          },
        }),
      ),
    );

    const user = userEvent.setup();
    await authenticateWithPat(user);

    const sourceItem = await screen.findByTestId(`course-item-${first.id}`);
    const targetItem = await screen.findByTestId(`course-item-${second.id}`);

    sourceItem.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 100,
        bottom: 100,
        width: 100,
        height: 100,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    targetItem.getBoundingClientRect = () =>
      ({
        left: 120,
        top: 0,
        right: 220,
        bottom: 100,
        width: 100,
        height: 100,
        x: 120,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    fireEvent.pointerDown(sourceItem, {
      pointerId: 1,
      pointerType: "touch",
      button: 0,
      clientX: 50,
      clientY: 50,
    });

    const touchMoveBeforeDrag = new Event("touchmove", { bubbles: true, cancelable: true });
    window.dispatchEvent(touchMoveBeforeDrag);
    expect(touchMoveBeforeDrag.defaultPrevented).toBe(false);

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });

    expect(sourceItem).toHaveAttribute("data-dragging", "true");
    expect(sourceItem.style.transform).toBe("");

    const overlay = screen.getByTestId("course-drag-overlay");
    expect(overlay.parentElement).toBe(document.body);
    expect(overlay).toHaveClass("fixed", "pointer-events-none");

    const touchMoveDuringDrag = new Event("touchmove", { bubbles: true, cancelable: true });
    window.dispatchEvent(touchMoveDuringDrag);
    expect(touchMoveDuringDrag.defaultPrevented).toBe(true);

    fireEvent.pointerMove(window, {
      pointerId: 1,
      pointerType: "touch",
      clientX: 160,
      clientY: 50,
    });
    expect(overlay.style.transform).toContain("translate3d(110px, 0px, 0px)");

    fireEvent.pointerUp(window, {
      pointerId: 1,
      pointerType: "touch",
      clientX: 160,
      clientY: 50,
    });
    expect(screen.queryByTestId("course-drag-overlay")).not.toBeInTheDocument();
  });

  it("keeps persisted dashboard_positions order when unsorted favorites are saved or positions endpoint fails", async () => {
    const favorites = fixtureCourses.filter((c) => c.is_favorite);
    const reversed = [...favorites].reverse();
    const positions = buildDashboardPositionsMap(reversed);

    await saveDashboardPositions(positions);
    await saveFavoriteCourses(favorites);

    const stored = await getStoredFavoriteCourses();
    expect(stored.map((c) => c.id)).toEqual(reversed.map((c) => c.id));

    const deferredFavorites = createDeferred<Response>();
    mswServer.use(
      http.get("*/canvas/api/v1/users/self/favorites/courses", () => deferredFavorites.promise),
      http.get("*/canvas/api/v1/users/self/dashboard_positions", () =>
        HttpResponse.json({ message: "unavailable" }, { status: 500 }),
      ),
    );

    const user = userEvent.setup();
    await authenticateWithPat(user, "pat-stored-positions");

    const listOnStartup = await screen.findByTestId("courses-tabs-view");
    const itemsBeforeNetwork = Array.from(listOnStartup.querySelectorAll("li")).map(
      (li) => li.textContent ?? "",
    );
    expect(itemsBeforeNetwork[0]).toContain(reversed[0]?.name);
    expect(itemsBeforeNetwork[1]).toContain(reversed[1]?.name);

    deferredFavorites.resolve(HttpResponse.json(favorites));

    await waitFor(async () => {
      const storedAfter = await getStoredFavoriteCourses();
      expect(storedAfter.map((c) => c.id)).toEqual(reversed.map((c) => c.id));
    });

    const itemsAfterNetwork = Array.from(listOnStartup.querySelectorAll("li")).map(
      (li) => li.textContent ?? "",
    );
    expect(itemsAfterNetwork[0]).toContain(reversed[0]?.name);
    expect(itemsAfterNetwork[1]).toContain(reversed[1]?.name);
  });
});
