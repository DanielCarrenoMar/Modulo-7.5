import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { mswServer } from "../../../test/msw.ts";
import { setStoredPat } from "../../auth/canvasSession.ts";
import type { ExpandedModulesRepository } from "./expandedModulesRepository.ts";
import { localExpandedModulesRepository } from "./localExpandedModulesRepository.ts";
import { remoteExpandedModulesRepository } from "./remoteExpandedModulesRepository.ts";

function setupRemoteExpandedModulesMock() {
  let storedExpandedModules: Record<string, number[]> = {};

  mswServer.use(
    http.get("*/courses/expanded-modules", () =>
      HttpResponse.json({
        ok: true,
        synced: true,
        expandedModules: storedExpandedModules,
      }),
    ),
    http.put("*/courses/expanded-modules", async ({ request }) => {
      const body = (await request.json()) as { expandedModules?: Record<string, number[]> };
      storedExpandedModules = body.expandedModules ?? {};
      return HttpResponse.json({
        ok: true,
        synced: true,
        expandedModules: storedExpandedModules,
      });
    }),
  );
}

describe.each<{ name: string; repo: ExpandedModulesRepository }>([
  {
    name: "localExpandedModulesRepository",
    repo: localExpandedModulesRepository,
  },
  {
    name: "remoteExpandedModulesRepository",
    repo: remoteExpandedModulesRepository,
  },
])("$name contract", ({ repo }) => {
  beforeEach(() => {
    localStorage.clear();
    setStoredPat("test-token");
    setupRemoteExpandedModulesMock();
  });

  it("reads empty map initially and persists expanded modules", async () => {
    const initial = await repo.getExpandedModules();
    expect(initial.expandedModules).toEqual({});

    const nextState = { "101": { 1: true, 2: true }, "202": { 5: true } } as const;
    const saved = await repo.saveExpandedModules(nextState);
    expect(saved.expandedModules).toEqual(nextState);

    const fetched = await repo.getExpandedModules();
    expect(fetched.expandedModules).toEqual(nextState);
  });
});
