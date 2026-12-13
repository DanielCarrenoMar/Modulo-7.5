import { getStoredServerSyncEnabled } from "../../storage/preferences.ts";
import { getExpandedModulesMap, setExpandedModulesMap } from "../globalState.ts";
import type {
  GlobalState,
  GlobalStateRepository,
  GlobalStateSnapshot,
} from "./globalStateRepository.ts";

async function getState(): Promise<GlobalStateSnapshot> {
  return {
    synced: getStoredServerSyncEnabled(),
    state: {
      expandedModules: getExpandedModulesMap(),
    },
  };
}

async function saveState(state: GlobalState): Promise<GlobalStateSnapshot> {
  setExpandedModulesMap(state.expandedModules);
  return {
    synced: getStoredServerSyncEnabled(),
    state: {
      expandedModules: getExpandedModulesMap(),
    },
  };
}

export const localGlobalStateRepository: GlobalStateRepository = {
  source: "local",
  getState,
  saveState,
};
