import type { CalendarDeadlineEvent } from "@modulo7/shared";
import { describe, expect, it, vi } from "vitest";
import {
  appleCalendarStrategy,
  googleCalendarStrategy,
  icsFileCalendarStrategy,
  resolveCalendarAction,
  type CalendarIntegrationStrategy,
  type CalendarLinkAction,
} from "./calendarIntegrationStrategy.ts";

const SAMPLE_EVENT: CalendarDeadlineEvent = {
  uid: "assignment-101@modulo7.ucab.edu.ve",
  courseId: 101,
  courseName: "Ingeniería de Software II",
  title: "Entrega 1",
  dueAt: "2026-12-01T23:59:00.000Z",
  source: "canvas_assignment",
  color: "#2A7F62",
};

describe("calendarIntegrationStrategy", () => {
  it("resolves a Google Calendar link action in googleCalendarStrategy", () => {
    const action = resolveCalendarAction(SAMPLE_EVENT, googleCalendarStrategy);

    expect(action.kind).toBe("link");
    const linkAction = action as CalendarLinkAction;
    expect(linkAction.openInNewTab).toBe(true);
    const parsed = URL.parse(linkAction.href);
    expect(parsed?.origin).toBe("https://calendar.google.com");
    expect(parsed?.searchParams.get("action")).toBe("TEMPLATE");
    expect(parsed?.searchParams.get("text")).toContain("Entrega 1");
  });

  it("resolves a data:text/calendar link action in appleCalendarStrategy", () => {
    const action = resolveCalendarAction(SAMPLE_EVENT, appleCalendarStrategy);

    expect(action.kind).toBe("link");
    const linkAction = action as CalendarLinkAction;
    expect(linkAction.openInNewTab).toBe(false);
    expect(linkAction.href.startsWith("data:text/calendar;charset=utf-8,")).toBe(true);
    const decoded = decodeURIComponent(
      linkAction.href.slice("data:text/calendar;charset=utf-8,".length),
    );
    expect(decoded).toContain("BEGIN:VCALENDAR");
    expect(decoded).toContain("Entrega 1");
  });

  it("resolves an executable download action in icsFileCalendarStrategy", () => {
    const action = resolveCalendarAction(SAMPLE_EVENT, icsFileCalendarStrategy);

    expect(action.kind).toBe("action");
  });

  it("delegates to whichever strategy function is passed as a parameter", () => {
    const customStrategy = vi.fn<CalendarIntegrationStrategy>((event) => ({
      kind: "link",
      href: `https://example.com/calendar?uid=${encodeURIComponent(event.uid)}`,
      openInNewTab: false,
    }));

    const action = resolveCalendarAction(SAMPLE_EVENT, customStrategy);

    expect(customStrategy).toHaveBeenCalledWith(SAMPLE_EVENT);
    expect(action).toEqual({
      kind: "link",
      href: "https://example.com/calendar?uid=assignment-101%40modulo7.ucab.edu.ve",
      openInNewTab: false,
    });
  });
});
