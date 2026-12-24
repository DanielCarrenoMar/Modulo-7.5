import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { authenticateWithPat, getLinkOrButton } from "../../test/helpers.ts";

function swipeHorizontal(
  element: HTMLElement,
  {
    startX,
    endX,
    startY = 200,
    endY = 200,
  }: { startX: number; endX: number; startY?: number; endY?: number },
) {
  fireEvent.touchStart(element, {
    touches: [{ clientX: startX, clientY: startY }],
  });
  fireEvent.touchMove(element, {
    touches: [{ clientX: endX, clientY: endY }],
  });
  fireEvent.touchEnd(element, {
    changedTouches: [{ clientX: endX, clientY: endY }],
  });
}

async function openCourseHome(user: ReturnType<typeof userEvent.setup>) {
  await authenticateWithPat(user);
  await user.click(getLinkOrButton(/Ingeniería de Software II/i));
  await screen.findByRole("tab", { name: /^inicio$/i });
  await screen.findByRole("tab", { name: /^módulos$/i });
  return screen.getByTestId("course-section-panel");
}

describe("course section horizontal swipe navigation", () => {
  it("switches between adjacent course sections when swiping left and right", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2026-12-01T12:00:00Z"));
    try {
      const user = userEvent.setup();
      const panel = await openCourseHome(user);

      expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );

      // Swipe left: Inicio -> Módulos
      swipeHorizontal(panel, { startX: 280, endX: 160 });

      await waitFor(() => {
        expect(screen.getByRole("tab", { name: /^módulos$/i })).toHaveAttribute(
          "aria-selected",
          "true",
        );
      });

      // Swipe left again: Módulos -> next visible tab
      const tabs = screen.getAllByRole("tab");
      const thirdTab = tabs[2];
      expect(thirdTab).toBeDefined();

      swipeHorizontal(panel, { startX: 280, endX: 160 });

      await waitFor(() => {
        expect(thirdTab).toHaveAttribute("aria-selected", "true");
      });

      // Swipe right: third tab -> Módulos
      swipeHorizontal(panel, { startX: 140, endX: 260 });

      await waitFor(() => {
        expect(screen.getByRole("tab", { name: /^módulos$/i })).toHaveAttribute(
          "aria-selected",
          "true",
        );
      });

      // Swipe right again: Módulos -> Inicio
      swipeHorizontal(panel, { startX: 140, endX: 260 });

      await waitFor(() => {
        expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute(
          "aria-selected",
          "true",
        );
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays on the first tab when swiping right at the start edge", async () => {
    const user = userEvent.setup();
    const panel = await openCourseHome(user);

    swipeHorizontal(panel, { startX: 120, endX: 260 });

    expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute("aria-selected", "true");
  });

  it("ignores vertical scrolls and short horizontal movements", async () => {
    const user = userEvent.setup();
    const panel = await openCourseHome(user);

    // Predominantly vertical swipe should not switch sections
    swipeHorizontal(panel, { startX: 200, endX: 160, startY: 300, endY: 120 });
    expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute("aria-selected", "true");

    // Short horizontal drag below commit threshold should not switch sections
    swipeHorizontal(panel, { startX: 200, endX: 165, startY: 200, endY: 200 });
    expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute("aria-selected", "true");
  });

  it("does not switch sections when swiping inside a horizontally scrollable child", async () => {
    const user = userEvent.setup();
    const panel = await openCourseHome(user);

    const scrollable = document.createElement("div");
    scrollable.style.overflowX = "auto";
    Object.defineProperty(scrollable, "scrollWidth", { value: 600, configurable: true });
    Object.defineProperty(scrollable, "clientWidth", { value: 200, configurable: true });
    Object.defineProperty(scrollable, "scrollLeft", { value: 0, configurable: true });
    panel.appendChild(scrollable);

    swipeHorizontal(scrollable, { startX: 260, endX: 120 });

    expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute("aria-selected", "true");

    scrollable.remove();
  });

  it("switches sections when swiping in empty bottom space outside the panel, but ignores tablist swipes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2026-12-01T12:00:00Z"));
    try {
      const user = userEvent.setup();
      await openCourseHome(user);

      // Swiping on the tablist itself should scroll tabs, not switch section
      const tablist = screen.getByRole("tablist", { name: /secciones del curso/i });
      swipeHorizontal(tablist, { startX: 260, endX: 120 });
      expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );

      // Navigate to Pendientes and swipe on the outer page container (bottom empty area)
      const pendientesTab = await screen.findByRole("tab", { name: /^pendientes$/i });
      await user.click(pendientesTab);
      expect(pendientesTab).toHaveAttribute("aria-selected", "true");

      const main = document.querySelector("main");
      expect(main).not.toBeNull();
      swipeHorizontal(main ?? document.body, { startX: 140, endX: 260 });

      await waitFor(() => {
        expect(pendientesTab).toHaveAttribute("aria-selected", "false");
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
