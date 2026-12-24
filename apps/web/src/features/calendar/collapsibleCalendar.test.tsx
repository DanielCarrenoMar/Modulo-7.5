import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { saveCustomEvents } from "../../lib/sync/db.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";
import {
  buildMonthGrid,
  buildWeekRowForDate,
  formatSelectedDayHeading,
  formatWeekHeading,
  getTodayDateKey,
  shiftDateKey,
} from "./calendarGrid.ts";

describe("calendarGrid helpers", () => {
  it("builds a full Sunday-to-Saturday month grid with overflow days", () => {
    // December 2026 starts on Tuesday (dayOfWeek = 2) and has 31 days
    const rows = buildMonthGrid(2026, 12);
    expect(rows.length).toBe(5);
    expect(rows[0]?.map((cell) => cell.day)).toEqual([29, 30, 1, 2, 3, 4, 5]);
    expect(rows[0]?.[0]?.isCurrentMonth).toBe(false);
    expect(rows[0]?.[2]?.isCurrentMonth).toBe(true);
    expect(rows[4]?.map((cell) => cell.day)).toEqual([27, 28, 29, 30, 31, 1, 2]);
  });

  it("builds the 7-day week row containing a target date", () => {
    const week = buildWeekRowForDate("2026-12-23", 2026, 12);
    expect(week.map((cell) => cell.day)).toEqual([20, 21, 22, 23, 24, 25, 26]);
  });

  it("formats selected day headings relative to today", () => {
    expect(formatSelectedDayHeading("2026-12-23", "2026-12-23")).toBe("Hoy");
    expect(formatSelectedDayHeading("2026-12-24", "2026-12-23")).toBe("Mañana");
    expect(formatSelectedDayHeading("2026-12-22", "2026-12-23")).toBe("Ayer");
    expect(formatSelectedDayHeading("2026-12-25", "2026-12-23")).toBe("Vie 25 dic");
  });

  it("formats week headings relative to today", () => {
    const thisWeek = buildWeekRowForDate("2026-12-23", 2026, 12);
    const nextWeek = buildWeekRowForDate("2026-12-30", 2026, 12);
    const prevWeek = buildWeekRowForDate("2026-12-16", 2026, 12);
    const laterWeek = buildWeekRowForDate("2027-01-06", 2027, 1);

    expect(formatWeekHeading(thisWeek, "2026-12-23")).toBe("Esta semana");
    expect(formatWeekHeading(nextWeek, "2026-12-23")).toBe("Próxima semana");
    expect(formatWeekHeading(prevWeek, "2026-12-23")).toBe("Semana pasada");
    expect(formatWeekHeading(laterWeek, "2026-12-23")).toBe("Semana 3–9 ene");
  });
});

describe("collapsible month/week calendar and floating + button", () => {
  it("renders full month calendar, collapses to week view on swipe up, and expands on swipe down", async () => {
    const user = userEvent.setup();
    const todayDateKey = getTodayDateKey(Date.now());
    const tomorrowDateKey = shiftDateKey(todayDateKey, 1);

    await saveCustomEvents([
      {
        id: "cal-dot-test-1",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega Mañana",
        date: tomorrowDateKey,
        weightPercent: 15,
      },
    ]);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    const calendar = await screen.findByTestId("collapsible-calendar");
    expect(calendar).toHaveAttribute("data-view-mode", "month");
    expect(within(calendar).getByText("DOM")).toBeInTheDocument();
    expect(within(calendar).getByText("MIÉ")).toBeInTheDocument();
    expect(within(calendar).getByText("SÁB")).toBeInTheDocument();
    const tomorrowDots = screen.getByTestId(`calendar-dots-${tomorrowDateKey}`);
    expect(tomorrowDots).toBeInTheDocument();
    expect(tomorrowDots.querySelectorAll("span")).toHaveLength(1);

    // Swipe up collapses to week view
    fireEvent.touchStart(calendar, { touches: [{ clientX: 180, clientY: 220 }] });
    fireEvent.touchMove(calendar, { touches: [{ clientX: 180, clientY: 160 }] });
    fireEvent.touchEnd(calendar, { changedTouches: [{ clientX: 180, clientY: 160 }] });

    expect(calendar).toHaveAttribute("data-view-mode", "week");
    expect(
      screen.getByRole("button", { name: /expandir calendario mensual/i }),
    ).toBeInTheDocument();

    // Swipe down expands back to month view without triggering pull-to-refresh
    fireEvent.touchStart(calendar, { touches: [{ clientX: 180, clientY: 120 }] });
    fireEvent.touchMove(calendar, { touches: [{ clientX: 180, clientY: 280 }] });
    expect(screen.queryByText("Suelta para sincronizar")).not.toBeInTheDocument();
    fireEvent.touchEnd(calendar, { changedTouches: [{ clientX: 180, clientY: 280 }] });

    expect(calendar).toHaveAttribute("data-view-mode", "month");
    expect(screen.queryByText("Sincronizando...")).not.toBeInTheDocument();

    // Once in month view, pulling down on the calendar allows pull-to-refresh
    fireEvent.touchStart(calendar, { touches: [{ clientX: 180, clientY: 120 }] });
    fireEvent.touchMove(calendar, { touches: [{ clientX: 180, clientY: 280 }] });
    expect(screen.getByText("Suelta para sincronizar")).toBeInTheDocument();
    fireEvent.touchCancel(calendar);
  });

  it("filters events by selected day, shows Sin eventos on empty days, and pre-fills date from + button", async () => {
    const user = userEvent.setup();
    const todayDateKey = getTodayDateKey(Date.now());
    const tomorrowDateKey = shiftDateKey(todayDateKey, 1);
    const inTwoDaysDateKey = shiftDateKey(todayDateKey, 2);

    await saveCustomEvents([
      {
        id: "cal-filter-1",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Quiz Mañana",
        date: tomorrowDateKey,
        weightPercent: 10,
      },
    ]);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));
    await screen.findByText("Quiz Mañana");

    const calendar = screen.getByTestId("collapsible-calendar");
    const emptyDayButton = calendar.querySelector<HTMLButtonElement>(
      `button[data-date="${inTwoDaysDateKey}"]`,
    );
    expect(emptyDayButton).not.toBeNull();
    await user.click(emptyDayButton!);

    expect(screen.getByText("Sin eventos")).toBeInTheDocument();
    expect(screen.queryByText("Quiz Mañana")).not.toBeInTheDocument();

    // Clicking the floating + button navigates to new event with the selected date pre-filled
    await user.click(screen.getByRole("button", { name: /crear evento/i }));
    await screen.findByRole("heading", { name: "Nuevo evento" });
    expect(screen.getByLabelText("Fecha")).toHaveValue(inTwoDaysDateKey);
  });

  it("keeps calendar in month view when scrolling the list, and filters to current week with Esta semana label when collapsed manually", async () => {
    const user = userEvent.setup();
    const todayDateKey = getTodayDateKey(Date.now());
    const inTwoWeeksDateKey = shiftDateKey(todayDateKey, 14);

    await saveCustomEvents([
      {
        id: "cal-week-this-1",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Informe Esta Semana",
        date: todayDateKey,
        weightPercent: 15,
      },
      {
        id: "cal-week-later-1",
        courseId: 102,
        courseName: "Sistemas Distribuidos",
        title: "Examen En Dos Semanas",
        date: inTwoWeeksDateKey,
        weightPercent: 25,
      },
    ]);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));
    await screen.findByText("Informe Esta Semana");
    expect(screen.getByText("Examen En Dos Semanas")).toBeInTheDocument();

    const calendar = screen.getByTestId("collapsible-calendar");
    const scrollArea = screen.getByTestId("calendar-events-scroll-area");
    const filterTrigger = screen.getByRole("button", { name: /filtrar por materias/i });

    expect(calendar).toHaveAttribute("data-view-mode", "month");
    expect(scrollArea.className).toContain("overflow-y-auto");
    expect(filterTrigger).toHaveTextContent("Todas las materias");

    // Scrolling down on the events list does NOT collapse the calendar
    fireEvent.wheel(scrollArea, { deltaY: 60 });
    expect(calendar).toHaveAttribute("data-view-mode", "month");
    expect(filterTrigger).toHaveTextContent("Todas las materias");

    // Swiping up directly on the calendar collapses to week view, shows Esta semana, and filters to the active week
    fireEvent.touchStart(calendar, { touches: [{ clientX: 180, clientY: 220 }] });
    fireEvent.touchMove(calendar, { touches: [{ clientX: 180, clientY: 160 }] });
    fireEvent.touchEnd(calendar, { changedTouches: [{ clientX: 180, clientY: 160 }] });

    expect(calendar).toHaveAttribute("data-view-mode", "week");
    expect(filterTrigger).toHaveTextContent("Esta semana");
    expect(screen.getByText("Informe Esta Semana")).toBeInTheDocument();
    expect(screen.queryByText("Examen En Dos Semanas")).not.toBeInTheDocument();

    // Expanding back to month view restores Todas las materias and all weeks
    fireEvent.touchStart(calendar, { touches: [{ clientX: 180, clientY: 120 }] });
    fireEvent.touchMove(calendar, { touches: [{ clientX: 180, clientY: 180 }] });
    fireEvent.touchEnd(calendar, { changedTouches: [{ clientX: 180, clientY: 180 }] });

    expect(calendar).toHaveAttribute("data-view-mode", "month");
    expect(filterTrigger).toHaveTextContent("Todas las materias");
    expect(screen.getByText("Examen En Dos Semanas")).toBeInTheDocument();

    // Selecting Esta semana from the dropdown switches to week view, and selecting Todas las materias returns to month view
    await user.click(filterTrigger);
    let listbox = screen.getByRole("listbox", { name: /seleccionar materias/i });
    expect(within(listbox).getByRole("option", { name: "Todas las materias" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(listbox).getByRole("option", { name: "Esta semana" })).toHaveAttribute(
      "aria-selected",
      "false",
    );

    await user.click(within(listbox).getByRole("option", { name: "Esta semana" }));
    expect(calendar).toHaveAttribute("data-view-mode", "week");
    expect(filterTrigger).toHaveTextContent("Esta semana");
    expect(screen.queryByText("Examen En Dos Semanas")).not.toBeInTheDocument();

    await user.click(filterTrigger);
    listbox = screen.getByRole("listbox", { name: /seleccionar materias/i });
    expect(within(listbox).getByRole("option", { name: "Esta semana" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await user.click(within(listbox).getByRole("option", { name: "Todas las materias" }));
    expect(calendar).toHaveAttribute("data-view-mode", "month");
    expect(filterTrigger).toHaveTextContent("Todas las materias");
    expect(screen.getByText("Examen En Dos Semanas")).toBeInTheDocument();
  });

  it("shows Todas las materias dropdown below the calendar and supports multi-select filtering", async () => {
    const user = userEvent.setup();
    const todayDateKey = getTodayDateKey(Date.now());
    const tomorrowDateKey = shiftDateKey(todayDateKey, 1);

    await saveCustomEvents([
      {
        id: "cal-multi-101",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega Software",
        date: tomorrowDateKey,
        weightPercent: 20,
      },
      {
        id: "cal-multi-102",
        courseId: 102,
        courseName: "Sistemas Distribuidos",
        title: "Entrega Distribuidos",
        date: tomorrowDateKey,
        weightPercent: 15,
      },
    ]);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));
    await screen.findByText("Entrega Software");
    expect(screen.getByText("Entrega Distribuidos")).toBeInTheDocument();

    const filterTrigger = screen.getByRole("button", { name: /filtrar por materias/i });
    expect(filterTrigger).toHaveTextContent("Todas las materias");

    // Open dropdown and select only course 101
    await user.click(filterTrigger);
    const listbox = screen.getByRole("listbox", { name: /seleccionar materias/i });
    await user.click(within(listbox).getByRole("option", { name: /Ingeniería de Software II/i }));

    expect(filterTrigger).toHaveTextContent("Ingeniería de Software II");
    expect(screen.getByText("Entrega Software")).toBeInTheDocument();
    expect(screen.queryByText("Entrega Distribuidos")).not.toBeInTheDocument();

    // Selecting the second course shows both selected courses ("2 materias")
    await user.click(within(listbox).getByRole("option", { name: /Sistemas Distribuidos/i }));
    expect(filterTrigger).toHaveTextContent("2 materias");
    expect(screen.getByText("Entrega Software")).toBeInTheDocument();
    expect(screen.getByText("Entrega Distribuidos")).toBeInTheDocument();

    // Selecting Eventos creados as well selects all options and resets to Todas las materias
    await user.click(within(listbox).getByRole("option", { name: /Eventos creados/i }));
    expect(filterTrigger).toHaveTextContent("Todas las materias");
    expect(screen.getByText("Entrega Software")).toBeInTheDocument();
    expect(screen.getByText("Entrega Distribuidos")).toBeInTheDocument();

    // Clicking outside closes the dropdown
    await user.click(screen.getByTestId("course-filter-backdrop"));
    expect(screen.queryByRole("listbox", { name: /seleccionar materias/i })).not.toBeInTheDocument();
  });

  it("renders today with an outline circle when unselected and a solid filled circle when selected", async () => {
    const user = userEvent.setup();
    const todayDateKey = getTodayDateKey(Date.now());

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    const calendar = await screen.findByTestId("collapsible-calendar");
    const todayButton = calendar.querySelector<HTMLButtonElement>(
      `button[data-date="${todayDateKey}"]`,
    );
    expect(todayButton).not.toBeNull();
    expect(todayButton).toHaveAttribute("aria-current", "date");
    expect(todayButton).toHaveAttribute("aria-pressed", "false");
    expect(todayButton!.className).toContain("ring-1");
    expect(todayButton!.className).not.toContain("bg-[var(--brand-primary)]");

    await user.click(todayButton!);

    expect(todayButton).toHaveAttribute("aria-pressed", "true");
    expect(todayButton!.className).toContain("bg-[var(--brand-primary)]");
    expect(todayButton!.className).not.toContain("ring-1");
  });

  it("accumulates colored dots below a day for multiple tasks including same-course tasks", async () => {
    const user = userEvent.setup();
    const todayDateKey = getTodayDateKey(Date.now());
    const tomorrowDateKey = shiftDateKey(todayDateKey, 1);

    await saveCustomEvents([
      {
        id: "cal-dot-101-a",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega Software 1",
        date: tomorrowDateKey,
        weightPercent: 10,
      },
      {
        id: "cal-dot-101-b",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega Software 2",
        date: tomorrowDateKey,
        weightPercent: 10,
      },
      {
        id: "cal-dot-102",
        courseId: 102,
        courseName: "Sistemas Distribuidos",
        title: "Entrega Distribuidos",
        date: tomorrowDateKey,
        weightPercent: 15,
      },
    ]);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));
    await screen.findByText("Entrega Software 1");

    const dotsContainer = screen.getByTestId(`calendar-dots-${tomorrowDateKey}`);
    const dots = Array.from(dotsContainer.querySelectorAll("span"));
    expect(dots).toHaveLength(3);
    expect(dots[0]?.style.backgroundColor).toBeTruthy();
    expect(dots[0]?.style.backgroundColor).toBe(dots[1]?.style.backgroundColor);
    expect(dots[0]?.style.backgroundColor).not.toBe(dots[2]?.style.backgroundColor);
  });
});
