import type { WorkerStore } from "./db/repositories.ts";
import type { WorkerEnv } from "./env.ts";

export interface CanvasAuthContext {
  pat: string;
  userId: string;
}

export interface NotebookAuthContext {
  projectId: string;
  accessToken: string;
}

export interface WorkerHonoEnv {
  Bindings: WorkerEnv;
  Variables: {
    fetchImpl: typeof fetch;
    nowMs: number;
    store: WorkerStore | null;
    canvasAuth: CanvasAuthContext;
    notebookAuth: NotebookAuthContext;
  };
}
