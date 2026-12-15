import type { CalendarDeadlineEvent } from "@modulo7/shared";
import { describe, expect, it } from "vitest";
import {
  appleCalendarFeedStrategy,
  appleCalendarStrategy,
  googleCalendarFeedStrategy,
  googleCalendarStrategy,
  icsFileCalendarStrategy,
  resolveCalendarAction,
  resolveCalendarFeedAction,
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

  it("resolves a Google Calendar subscription URL in googleCalendarFeedStrategy using webcal://", () => {
    const webcalUrl = "webcal://modulo7.ucab.edu.ve/calendar/abc123.ics";
    const action = resolveCalendarFeedAction(webcalUrl, googleCalendarFeedStrategy);

    expect(action).toEqual({
      kind: "link",
      href: "https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fmodulo7.ucab.edu.ve%2Fcalendar%2Fabc123.ics",
      openInNewTab: true,
    });
  });

  it("resolves a direct webcal:// link in appleCalendarFeedStrategy", () => {
    const webcalUrl = "webcal://modulo7.ucab.edu.ve/calendar/abc123.ics";
    const action = resolveCalendarFeedAction(webcalUrl, appleCalendarFeedStrategy);

    expect(action).toEqual({
      kind: "link",
      href: webcalUrl,
      openInNewTab: false,
    });
  });
});
