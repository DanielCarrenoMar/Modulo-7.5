import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isChunkLoadError, tryRecoverFromChunkError } from "./chunkRecovery.ts";

describe("chunkRecovery", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects dynamic import and MIME type chunk errors", () => {
    expect(
      isChunkLoadError(
        new TypeError(
          "Failed to fetch dynamically imported module: https://modulo-7-5-web.danielcm.workers.dev/assets/DocumentFileViewer-onrYnPCH.js",
        ),
      ),
    ).toBe(true);
    expect(
      isChunkLoadError(
        new Error(
          'Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".',
        ),
      ),
    ).toBe(true);
    expect(isChunkLoadError(new Error("Normal network timeout"))).toBe(false);
  });

  it("reloads once for a chunk error and respects the reload cooldown", async () => {
    const reloadSpy = vi.fn<() => void>();
    const originalLocationDescriptor = Object.getOwnPropertyDescriptor(window, "location");
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, reload: reloadSpy },
    });

    try {
      const chunkError = new TypeError("Failed to fetch dynamically imported module");
      const firstAttempt = await tryRecoverFromChunkError(chunkError);
      expect(firstAttempt).toBe(true);
      expect(reloadSpy).toHaveBeenCalledTimes(1);

      const secondAttempt = await tryRecoverFromChunkError(chunkError);
      expect(secondAttempt).toBe(false);
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    } finally {
      if (originalLocationDescriptor) {
        Object.defineProperty(window, "location", originalLocationDescriptor);
      }
    }
  });
});
