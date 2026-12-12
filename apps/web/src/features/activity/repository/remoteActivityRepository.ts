import { getStoredPat } from "../../../lib/auth/canvasSession.ts";
import {
  getCalendarEventsFromWorker,
  updateActivityLastSeenOnWorker,
} from "../../../lib/push/pushApi.ts";
import type { ActivityRepository } from "./activityRepository.ts";

async function getLastSeenActivityAt(): Promise<string | null> {
  const token = getStoredPat() ?? "";
  const response = await getCalendarEventsFromWorker(token);
  return response.lastSeenActivityAt ?? null;
}

async function saveLastSeenActivityAt(isoTimestamp: string | null): Promise<string | null> {
  const trimmed = isoTimestamp?.trim() ?? "";
  if (trimmed.length === 0) {
    return null;
  }
  const token = getStoredPat() ?? "";
  const response = await updateActivityLastSeenOnWorker(token, trimmed);
  return response.lastSeenActivityAt;
}

export const remoteActivityRepository: ActivityRepository = {
  source: "remote",
  getLastSeenActivityAt,
  saveLastSeenActivityAt,
};
