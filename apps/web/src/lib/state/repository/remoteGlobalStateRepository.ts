import { getStoredPat } from "../../auth/canvasSession.ts";
import {
  getGlobalStateFromWorker,
  updateGlobalStateOnWorker,
} from "../../push/pushApi.ts";
import { fromExpandedModulesPayload, toExpandedModulesPayload } from "../globalState.ts";
import type {
  GlobalState,
  GlobalStateRepository,
  GlobalStateSnapshot,
} from "./globalStateRepository.ts";

async function getState(): Promise<GlobalStateSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await getGlobalStateFromWorker(token);
  return {
    synced: Boolean(response.synced),
    state: {
      expandedModules: fromExpandedModulesPayload(response.state?.expandedModules ?? {}),
    },
  };
}

async function saveState(state: GlobalState): Promise<GlobalStateSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await updateGlobalStateOnWorker(token, {
    expandedModules: toExpandedModulesPayload(state.expandedModules),
  });
  return {
    synced: response.synced ?? true,
    state: {
      expandedModules: fromExpandedModulesPayload(response.state?.expandedModules ?? {}),
    },
  };
}

export const remoteGlobalStateRepository: GlobalStateRepository = {
  source: "remote",
  getState,
  saveState,
};
