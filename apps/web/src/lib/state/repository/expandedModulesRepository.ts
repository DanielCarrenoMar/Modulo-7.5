import type { ExpandedModulesMap } from "../globalState.ts";

export type ExpandedModulesRepositorySource = "local" | "remote";

export interface ExpandedModulesSnapshot {
  synced: boolean;
  expandedModules: ExpandedModulesMap;
}

export interface ExpandedModulesRepository {
  readonly source: ExpandedModulesRepositorySource;
  getExpandedModules: () => Promise<ExpandedModulesSnapshot>;
  saveExpandedModules: (expandedModules: ExpandedModulesMap) => Promise<ExpandedModulesSnapshot>;
}
