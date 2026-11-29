import {
  buildGoogleCalendarUrl,
  buildIcsDataUrl,
  generateIcsCalendar,
  type CalendarDeadlineEvent,
} from "@modulo7/shared";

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

function triggerIcsDownload(events: readonly CalendarDeadlineEvent[], filename: string): void {
  const icsContent = generateIcsCalendar(events);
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
  href: buildIcsDataUrl([event], { dtStamp: event.dueAt }),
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
