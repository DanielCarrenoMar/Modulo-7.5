import type { MatchedScheduleBlock } from "@modulo7/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { WeeklyScheduleGrid } from "./WeeklyScheduleGrid.tsx";

const SAMPLE_BLOCKS: MatchedScheduleBlock[] = [
  {
    id: "101-3-480-590",
    nrc: "101",
    courseId: 1,
    courseName: "Cálculo III",
    canvasCourseName: "Cálculo III",
    matchSource: "nrc",
    professor: "Prof. Ana",
    dayOfWeek: 3,
    startTime: "08:00",
    endTime: "09:50",
    startMinutes: 480,
    endMinutes: 590,
    room: "A1-101",
  },
];

describe("WeeklyScheduleGrid auto-scroll", () => {
  it("centers today's column when the grid overflows horizontally", () => {
    const scrollToSpy = vi.fn<(options: ScrollToOptions) => void>();

    const { container, rerender } = render(
      <MemoryRouter>
        <WeeklyScheduleGrid
          blocks={SAMPLE_BLOCKS}
          currentTime={{ dayOfWeek: 1, minutesFromMidnight: 500 }}
        />
      </MemoryRouter>,
    );

    const grid = container.querySelector('[data-testid="weekly-schedule-grid"]');
    const scrollContainer = grid?.querySelector(".overflow-x-auto") as HTMLDivElement;
    const wednesdayHeader = screen.getByText(/miércoles/i);

    Object.defineProperty(scrollContainer, "scrollWidth", { value: 708, configurable: true });
    Object.defineProperty(scrollContainer, "clientWidth", { value: 360, configurable: true });
    Object.defineProperty(scrollContainer, "scrollTo", { value: scrollToSpy, configurable: true });
    Object.defineProperty(wednesdayHeader, "offsetLeft", { value: 318, configurable: true });
    Object.defineProperty(wednesdayHeader, "offsetWidth", { value: 130, configurable: true });

    // Trigger effect now that layout metrics are present
    rerender(
      <MemoryRouter>
        <WeeklyScheduleGrid
          blocks={SAMPLE_BLOCKS}
          currentTime={{ dayOfWeek: 3, minutesFromMidnight: 500 }}
        />
      </MemoryRouter>,
    );

    // visibleWidth = 360 - 58 = 302
    // rawTargetLeft = 318 - 58 - (302 - 130) / 2 = 260 - 86 = 174
    expect(scrollToSpy).toHaveBeenCalledTimes(1);
    expect(scrollToSpy).toHaveBeenCalledWith({ left: 174, behavior: "smooth" });
  });

  it("does not scroll when there is no horizontal overflow", () => {
    const scrollToSpy = vi.fn<(options: ScrollToOptions) => void>();

    const { container, rerender } = render(
      <MemoryRouter>
        <WeeklyScheduleGrid
          blocks={SAMPLE_BLOCKS}
          currentTime={{ dayOfWeek: 1, minutesFromMidnight: 500 }}
        />
      </MemoryRouter>,
    );

    const grid = container.querySelector('[data-testid="weekly-schedule-grid"]');
    const scrollContainer = grid?.querySelector(".overflow-x-auto") as HTMLDivElement;

    Object.defineProperty(scrollContainer, "scrollWidth", { value: 708, configurable: true });
    Object.defineProperty(scrollContainer, "clientWidth", { value: 800, configurable: true });
    Object.defineProperty(scrollContainer, "scrollTo", { value: scrollToSpy, configurable: true });

    rerender(
      <MemoryRouter>
        <WeeklyScheduleGrid
          blocks={SAMPLE_BLOCKS}
          currentTime={{ dayOfWeek: 3, minutesFromMidnight: 500 }}
        />
      </MemoryRouter>,
    );

    expect(scrollToSpy).not.toHaveBeenCalled();
  });
});
