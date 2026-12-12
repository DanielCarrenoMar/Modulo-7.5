import {
  getStoredLastSeenActivityAt,
  setStoredLastSeenActivityAt,
} from "../../../lib/storage/preferences.ts";
import type { ActivityRepository } from "./activityRepository.ts";

function getLastSeenActivityAt(): Promise<string | null> {
  return Promise.resolve(getStoredLastSeenActivityAt());
}

function saveLastSeenActivityAt(isoTimestamp: string | null): Promise<string | null> {
  setStoredLastSeenActivityAt(isoTimestamp);
  return Promise.resolve(getStoredLastSeenActivityAt());
}

export const localActivityRepository: ActivityRepository = {
  source: "local",
  getLastSeenActivityAt,
  saveLastSeenActivityAt,
};
