import { getStoredPat } from "../../auth/canvasSession.ts";
import {
  getExpandedModulesFromWorker,
  updateExpandedModulesOnWorker,
} from "../../push/pushApi.ts";
import {
  fromExpandedModulesPayload,
  toExpandedModulesPayload,
  type ExpandedModulesMap,
} from "../globalState.ts";
import type {
  ExpandedModulesRepository,
  ExpandedModulesSnapshot,
} from "./expandedModulesRepository.ts";

async function getExpandedModules(): Promise<ExpandedModulesSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await getExpandedModulesFromWorker(token);
  return {
    synced: Boolean(response.synced),
    expandedModules: fromExpandedModulesPayload(response.expandedModules ?? {}),
  };
}

async function saveExpandedModules(
  expandedModules: ExpandedModulesMap,
): Promise<ExpandedModulesSnapshot> {
  const token = getStoredPat() ?? "";
  const response = await updateExpandedModulesOnWorker(
    token,
    toExpandedModulesPayload(expandedModules),
  );
  return {
    synced: response.synced ?? true,
    expandedModules: fromExpandedModulesPayload(response.expandedModules ?? {}),
  };
}

export const remoteExpandedModulesRepository: ExpandedModulesRepository = {
  source: "remote",
  getExpandedModules,
  saveExpandedModules,
};
