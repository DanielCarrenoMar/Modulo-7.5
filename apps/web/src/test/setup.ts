import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, beforeAll } from "vitest";
import { mswServer } from "./msw.ts";

beforeAll(() => {
  mswServer.listen({ onUnhandledFrame: "error" });
});

afterEach(() => {
  cleanup();
  mswServer.resetHandlers();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

afterAll(() => {
  mswServer.close();
});
