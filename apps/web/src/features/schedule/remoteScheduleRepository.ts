import type { ScheduleSyncPayload } from "@modulo7/shared";
import {
  deleteScheduleOnWorker,
  getScheduleFromWorker,
  upsertScheduleOnWorker,
} from "../../lib/platform/pushApi.ts";

export interface RemoteScheduleSnapshot {
  synced: boolean;
  schedule: ScheduleSyncPayload | null;
}

export interface RemoteScheduleRepository {
  getSnapshot(token: string): Promise<RemoteScheduleSnapshot>;
  upsert(token: string, payload: ScheduleSyncPayload): Promise<RemoteScheduleSnapshot>;
  remove(token: string, deletedAt: string): Promise<RemoteScheduleSnapshot>;
}

export const remoteScheduleRepository: RemoteScheduleRepository = {
  async getSnapshot(token) {
    const response = await getScheduleFromWorker(token);
    return {
      synced: Boolean(response.synced),
      schedule: response.schedule ?? null,
    };
  },
  async upsert(token, payload) {
    const response = await upsertScheduleOnWorker(token, payload);
    return {
      synced: Boolean(response.synced),
      schedule: response.schedule ?? null,
    };
  },
  async remove(token, deletedAt) {
    const response = await deleteScheduleOnWorker(token, deletedAt);
    return {
      synced: Boolean(response.synced),
      schedule: response.schedule ?? null,
    };
  },
};
