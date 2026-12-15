export type ActivityRepositorySource = "local" | "remote";

export interface ActivityRepository {
  readonly source: ActivityRepositorySource;
  getLastSeenActivityAt: () => Promise<string | null>;
  saveLastSeenActivityAt: (isoTimestamp: string | null) => Promise<string | null>;
}
