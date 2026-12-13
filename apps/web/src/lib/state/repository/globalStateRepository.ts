import type { ExpandedModulesMap } from "../globalState.ts";

export type GlobalStateRepositorySource = "local" | "remote";

export interface GlobalState {
  expandedModules: ExpandedModulesMap;
}

export interface GlobalStateSnapshot {
  synced: boolean;
  state: GlobalState;
}

export interface GlobalStateRepository {
  readonly source: GlobalStateRepositorySource;
  getState: () => Promise<GlobalStateSnapshot>;
  saveState: (state: GlobalState) => Promise<GlobalStateSnapshot>;
}
