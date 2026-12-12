import type { CustomCalendarEvent } from "@modulo7/shared";

export type CalendarRepositorySource = "local" | "remote";

export interface CalendarSnapshot {
  synced: boolean;
  customEvents: CustomCalendarEvent[];
  deletedEventUids: string[];
}

export interface SaveCalendarChangesInput {
  customEvents?: readonly CustomCalendarEvent[];
  deletedEventUids?: readonly string[];
  courseColors?: Readonly<Record<number, string>>;
}

export interface CalendarRepository {
  readonly source: CalendarRepositorySource;
  getSnapshot: () => Promise<CalendarSnapshot>;
  saveChanges: (changes: SaveCalendarChangesInput) => Promise<CalendarSnapshot>;
  deleteEvent: (uid: string) => Promise<void>;
}
