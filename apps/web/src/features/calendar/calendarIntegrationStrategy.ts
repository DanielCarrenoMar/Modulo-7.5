import {
  buildGoogleCalendarUrl,
  buildIcsDataUrl,
  generateIcsCalendar,
  type CalendarDeadlineEvent,
} from "@modulo7/shared";

export type CalendarPlatform = "android" | "ios" | "desktop";

export function detectCalendarPlatform(): CalendarPlatform {
  if (typeof navigator === "undefined") {
    return "desktop";
  }

  const userAgent = navigator.userAgent ?? "";
  if (/android/i.test(userAgent)) {
    return "android";
  }

  if (
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  ) {
    return "ios";
  }

  return "desktop";
}

export interface CalendarLinkAction {
  readonly kind: "link";
  readonly href: string;
  readonly openInNewTab?: boolean;
}

export interface CalendarCallbackAction {
  readonly kind: "action";
  readonly execute: () => void | Promise<void>;
}

export type CalendarIntegrationAction = CalendarLinkAction | CalendarCallbackAction;

export type CalendarIntegrationStrategy = (
  event: CalendarDeadlineEvent,
) => CalendarIntegrationAction;

export type CalendarFeedSubscriptionStrategy = (webcalUrl: string) => CalendarLinkAction;

function triggerIcsDownload(events: readonly CalendarDeadlineEvent[], filename: string): void {
  const icsContent = generateIcsCalendar(events, { maxOverdueMs: Number.POSITIVE_INFINITY });
  const blob = Reflect.construct(Blob, [
    [icsContent],
    { type: "text/calendar;charset=utf-8" },
  ]) as Blob;
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.setAttribute("href", blobUrl);
  anchor.setAttribute("download", filename);
  anchor.click();
  URL.revokeObjectURL(blobUrl);
}

/** Opens Google Calendar with an all-day event template (default for Android). */
export const googleCalendarStrategy: CalendarIntegrationStrategy = (event) => ({
  kind: "link",
  href: buildGoogleCalendarUrl(event),
  openInNewTab: true,
});

/** Opens Apple Calendar via a text/calendar data URI (default for iOS). */
export const appleCalendarStrategy: CalendarIntegrationStrategy = (event) => ({
  kind: "link",
  href: buildIcsDataUrl([event], {
    dtStamp: event.dueAt,
    maxOverdueMs: Number.POSITIVE_INFINITY,
  }),
  openInNewTab: false,
});

/** Downloads a single-event .ics file (default for desktop). */
export const icsFileCalendarStrategy: CalendarIntegrationStrategy = (event) => ({
  kind: "action",
  execute() {
    triggerIcsDownload([event], `${event.uid}.ics`);
  },
});

/** Resolves the calendar integration action by delegating to the provided strategy. */
export function resolveCalendarAction(
  event: CalendarDeadlineEvent,
  strategy: CalendarIntegrationStrategy,
): CalendarIntegrationAction {
  return strategy(event);
}

/** Subscribes to a webcal/HTTPS feed via Google Calendar's add-by-URL endpoint. */
export const googleCalendarFeedStrategy: CalendarFeedSubscriptionStrategy = (feedUrl) => {
  const webcalUrl = feedUrl.replace(/^https?:/i, "webcal:");
  return {
    kind: "link",
    href: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`,
    openInNewTab: true,
  };
};

/** Subscribes to a webcal feed via Apple Calendar's native webcal:// handler. */
export const appleCalendarFeedStrategy: CalendarFeedSubscriptionStrategy = (webcalUrl) => ({
  kind: "link",
  href: webcalUrl,
  openInNewTab: false,
});

/** Selects the feed subscription strategy matching the current device platform. */
export function selectCalendarFeedStrategy(
  platform: CalendarPlatform,
): CalendarFeedSubscriptionStrategy {
  switch (platform) {
    case "ios":
      return appleCalendarFeedStrategy;
    case "android":
    case "desktop":
      return googleCalendarFeedStrategy;
  }
}

/** Resolves the calendar feed subscription action by delegating to the provided strategy. */
export function resolveCalendarFeedAction(
  webcalUrl: string,
  strategy: CalendarFeedSubscriptionStrategy,
): CalendarLinkAction {
  return strategy(webcalUrl);
}
