import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, beforeAll } from "vitest";
import {
  clearIndexedDbDatabases,
  installMatchMediaMock,
  resetNavigatorOnline,
  resetNetworkConnection,
  resetStandaloneDisplayMode,
  resetSystemPrefersDark,
} from "./helpers.ts";
import { mswServer } from "./msw.ts";

installMatchMediaMock();

beforeAll(() => {
  mswServer.listen({ onUnhandledFrame: "error" });
});

afterEach(async () => {
  cleanup();
  mswServer.resetHandlers();
  localStorage.clear();
  await clearIndexedDbDatabases();
  document.documentElement.classList.remove("dark");
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute("data-palette");
  window.history.replaceState({}, "", "/");
  resetSystemPrefersDark();
  resetStandaloneDisplayMode();
  resetNavigatorOnline();
  resetNetworkConnection();
});

afterAll(() => {
  mswServer.close();
});
