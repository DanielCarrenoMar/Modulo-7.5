import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, beforeAll } from "vitest";
import { installMatchMediaMock, resetSystemPrefersDark } from "./helpers.ts";
import { mswServer } from "./msw.ts";

installMatchMediaMock();

beforeAll(() => {
  mswServer.listen({ onUnhandledFrame: "error" });
});

afterEach(() => {
  cleanup();
  mswServer.resetHandlers();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
  window.history.replaceState({}, "", "/");
  resetSystemPrefersDark();
});

afterAll(() => {
  mswServer.close();
});
