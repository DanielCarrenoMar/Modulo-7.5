import type { CustomCalendarEvent, PushPreferences } from "@modulo7/shared";

export type PushPreferencesRepositorySource = "local" | "remote";

export interface PushPreferencesSnapshot {
  enabled: boolean;
  subscribed?: boolean;
  feedToken: string | null;
  preferences: PushPreferences;
}

export interface SavePushPreferencesResult {
  preferences: PushPreferences;
  feedToken: string | null;
  subscribed?: boolean;
  deletedEventUids?: string[];
  customEvents?: CustomCalendarEvent[];
}

export interface PushPreferencesRepository {
  readonly source: PushPreferencesRepositorySource;
  getPreferences: () => Promise<PushPreferencesSnapshot>;
  savePreferences: (preferences: PushPreferences) => Promise<SavePushPreferencesResult>;
}
