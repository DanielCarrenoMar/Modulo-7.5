import type { WorkerStore } from "./db/repositories.ts";
import type { WebPushDispatchMessage, WorkerEnv } from "./env.ts";
import type { AnonymousPresenceRecorder } from "./services/anonymousPresence.ts";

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
    sendWebPush: (message: WebPushDispatchMessage) => Promise<void>;
    presenceRecorder: AnonymousPresenceRecorder;
    canvasAuth: CanvasAuthContext;
    notebookAuth: NotebookAuthContext;
  };
}
