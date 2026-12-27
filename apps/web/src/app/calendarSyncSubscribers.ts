import { registerGraderCalendarSyncSubscriber } from "../lib/external/grader/graderSyncService.ts";
import { calendarEventsBus } from "../lib/sync/calendarEventsBus.ts";
import { registerRemoteCalendarSyncSubscriber } from "../lib/sync/calendarSync.ts";

let activeDisposers: Array<() => void> | null = null;

/**
 * Registers the default calendar event subscribers (remote Worker storage and Grader)
 * idempotently on the shared `calendarEventsBus`.
 */
export function initCalendarSyncSubscribers(): void {
  if (activeDisposers !== null) {
    return;
  }
  activeDisposers = [
    registerRemoteCalendarSyncSubscriber(),
    registerGraderCalendarSyncSubscriber(),
  ];
}

export function disposeCalendarSyncSubscribers(): void {
  if (activeDisposers === null) {
    return;
  }
  const disposers = activeDisposers;
  activeDisposers = null;
  for (const dispose of disposers) {
    dispose();
  }
}

export function resetCalendarSyncSubscribersForTests(): void {
  disposeCalendarSyncSubscribers();
  calendarEventsBus.clear();
  initCalendarSyncSubscribers();
}
