import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { mswServer } from "../../../test/msw.ts";
import { setStoredPat } from "../../auth/canvasSession.ts";
import type { GlobalStateRepository } from "./globalStateRepository.ts";
import { localGlobalStateRepository } from "./localGlobalStateRepository.ts";
import { remoteGlobalStateRepository } from "./remoteGlobalStateRepository.ts";

function setupRemoteGlobalStateMock() {
  let storedState: { expandedModules?: Record<string, number[]> } = { expandedModules: {} };

  mswServer.use(
    http.get("*/global-state", () =>
      HttpResponse.json({
        ok: true,
        synced: true,
        state: storedState,
      }),
    ),
    http.put("*/global-state", async ({ request }) => {
      const body = (await request.json()) as {
        state?: { expandedModules?: Record<string, number[]> };
      };
      storedState = body.state ?? { expandedModules: {} };
      return HttpResponse.json({
        ok: true,
        synced: true,
        state: storedState,
      });
    }),
  );
}

describe.each<{ name: string; repo: GlobalStateRepository }>([
  {
    name: "localGlobalStateRepository",
    repo: localGlobalStateRepository,
  },
  {
    name: "remoteGlobalStateRepository",
    repo: remoteGlobalStateRepository,
  },
])("$name contract", ({ repo }) => {
  beforeEach(() => {
    localStorage.clear();
    setStoredPat("test-token");
    setupRemoteGlobalStateMock();
  });

  it("reads empty state initially and persists global state", async () => {
    const initial = await repo.getState();
    expect(initial.state).toEqual({ expandedModules: {} });

    const nextState = {
      expandedModules: { "101": { 1: true, 2: true }, "202": { 5: true } },
    } as const;
    const saved = await repo.saveState(nextState);
    expect(saved.state).toEqual(nextState);

    const fetched = await repo.getState();
    expect(fetched.state).toEqual(nextState);
  });
});
