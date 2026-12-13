import { getStoredServerSyncEnabled } from "../../storage/preferences.ts";
import {
  getExpandedModulesMap,
  setExpandedModulesMap,
  type ExpandedModulesMap,
} from "../globalState.ts";
import type {
  ExpandedModulesRepository,
  ExpandedModulesSnapshot,
} from "./expandedModulesRepository.ts";

async function getExpandedModules(): Promise<ExpandedModulesSnapshot> {
  return {
    synced: getStoredServerSyncEnabled(),
    expandedModules: getExpandedModulesMap(),
  };
}

async function saveExpandedModules(
  expandedModules: ExpandedModulesMap,
): Promise<ExpandedModulesSnapshot> {
  setExpandedModulesMap(expandedModules);
  return {
    synced: getStoredServerSyncEnabled(),
    expandedModules: getExpandedModulesMap(),
  };
}

export const localExpandedModulesRepository: ExpandedModulesRepository = {
  source: "local",
  getExpandedModules,
  saveExpandedModules,
};
