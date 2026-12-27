import type { CanvasCourse, CustomCalendarEvent } from "@modulo7/shared";

export type CalendarUpdateSource = "local" | "remote";

export interface CalendarEventsUpsertedEvent {
  readonly type: "upserted";
  readonly source: CalendarUpdateSource;
  /** All records written locally (active + soft-delete tombstones). */
  readonly events: readonly CustomCalendarEvent[];
  /** Active events only (without deletedAt). */
  readonly activeEvents: readonly CustomCalendarEvent[];
  /** Soft-delete tombstones only (with deletedAt). */
  readonly tombstones: readonly CustomCalendarEvent[];
  /** Full list of active events after applying the local change. */
  readonly snapshotActiveEvents: readonly CustomCalendarEvent[];
  readonly token?: string;
  readonly courseColors?: Readonly<Record<number, string>>;
  readonly currentCourses?: readonly CanvasCourse[];
  /** Allows skipping immediate push to the remote worker (e.g. calendarFeedEnabled=false or tests). */
  readonly shouldSyncWithServer?: boolean;
}

export interface CalendarEventDeletedEvent {
  readonly type: "deleted";
  readonly source: CalendarUpdateSource;
  readonly uid: string;
  readonly customEventId: string | null;
  readonly token?: string;
}

export interface CalendarEventsSyncedEvent {
  readonly type: "synced";
  readonly source: "remote";
  readonly customEvents: readonly CustomCalendarEvent[];
  readonly deletedEventUids: readonly string[];
  readonly remoteSynced: boolean;
}

export interface CalendarEventsWipedEvent {
  readonly type: "wiped";
  readonly source: "local";
}

export type CalendarEventsChangeEvent =
  | CalendarEventsUpsertedEvent
  | CalendarEventDeletedEvent
  | CalendarEventsSyncedEvent
  | CalendarEventsWipedEvent;

export type CalendarEventsSubscriber = (event: CalendarEventsChangeEvent) => void | Promise<void>;

export interface CalendarEventsBus {
  subscribe: (subscriber: CalendarEventsSubscriber) => () => void;
  publish: (event: CalendarEventsChangeEvent) => Promise<void>;
  clear: () => void;
  getSubscriberCount: () => number;
}

export function createCalendarEventsBus(): CalendarEventsBus {
  const subscribers = new Set<CalendarEventsSubscriber>();

  function subscribe(subscriber: CalendarEventsSubscriber): () => void {
    subscribers.add(subscriber);
    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      subscribers.delete(subscriber);
    };
  }

  async function publish(event: CalendarEventsChangeEvent): Promise<void> {
    if (subscribers.size === 0) {
      return;
    }
    const snapshot = [...subscribers];
    await Promise.allSettled(
      snapshot.map(async (subscriber) => {
        await subscriber(event);
      }),
    );
  }

  function clear(): void {
    subscribers.clear();
  }

  function getSubscriberCount(): number {
    return subscribers.size;
  }

  return {
    subscribe,
    publish,
    clear,
    getSubscriberCount,
  };
}

export const calendarEventsBus: CalendarEventsBus = createCalendarEventsBus();

export function subscribeCalendarEvents(subscriber: CalendarEventsSubscriber): () => void {
  return calendarEventsBus.subscribe(subscriber);
}

export function publishCalendarEventsChange(event: CalendarEventsChangeEvent): Promise<void> {
  return calendarEventsBus.publish(event);
}
