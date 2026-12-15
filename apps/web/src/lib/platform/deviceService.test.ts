import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setNavigatorOnline } from "../../test/helpers.ts";
import { setStandaloneDisplayMode } from "../../test/env.ts";
import {
  detectDevicePlatform,
  detectDeviceType,
  getDeviceCapabilities,
  useDeviceCapabilities,
} from "./deviceService.ts";

function mockNavigatorProperty(key: string, value: unknown): () => void {
  const original = Object.getOwnPropertyDescriptor(navigator, key);
  Object.defineProperty(navigator, key, {
    configurable: true,
    writable: true,
    value,
  });
  return () => {
    if (original) {
      Object.defineProperty(navigator, key, original);
    } else {
      Reflect.deleteProperty(navigator, key);
    }
  };
}

describe("deviceService", () => {
  const restorers: Array<() => void> = [];

  afterEach(() => {
    while (restorers.length > 0) {
      restorers.pop()?.();
    }
    setNavigatorOnline(true);
    setStandaloneDisplayMode(true);
  });

  it("detects desktop PC from User-Agent regardless of viewport size", () => {
    restorers.push(
      mockNavigatorProperty(
        "userAgent",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      ),
      mockNavigatorProperty("platform", "Win32"),
      mockNavigatorProperty("maxTouchPoints", 0),
    );

    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 360,
    });
    restorers.push(() => {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        writable: true,
        value: originalInnerWidth,
      });
    });

    expect(detectDevicePlatform()).toBe("desktop");
    expect(detectDeviceType()).toBe("desktop");

    const caps = getDeviceCapabilities();
    expect(caps.deviceType).toBe("desktop");
  });

  it("detects Android phone and iPhone as phone/mobile", () => {
    restorers.push(
      mockNavigatorProperty(
        "userAgent",
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36",
      ),
      mockNavigatorProperty("maxTouchPoints", 5),
    );

    expect(detectDevicePlatform()).toBe("android");
    expect(detectDeviceType()).toBe("phone");

    restorers.push(
      mockNavigatorProperty(
        "userAgent",
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
      ),
    );

    expect(detectDevicePlatform()).toBe("ios");
    expect(detectDeviceType()).toBe("phone");
    expect(getDeviceCapabilities().deviceType).toBe("phone");
    expect(getDeviceCapabilities().hasTouch).toBe(true);
  });

  it("detects iPadOS (MacIntel + touch) and Android tablets as tablet", () => {
    restorers.push(
      mockNavigatorProperty(
        "userAgent",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
      ),
      mockNavigatorProperty("platform", "MacIntel"),
      mockNavigatorProperty("maxTouchPoints", 5),
    );

    expect(detectDevicePlatform()).toBe("ios");
    expect(detectDeviceType()).toBe("tablet");
    expect(getDeviceCapabilities().deviceType).toBe("tablet");

    restorers.push(
      mockNavigatorProperty(
        "userAgent",
        "Mozilla/5.0 (Linux; Android 14; Tab S9) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      ),
    );
    expect(detectDevicePlatform()).toBe("android");
    expect(detectDeviceType()).toBe("tablet");
  });

  it("reports cellular data support and network info from NetworkInformation API", () => {
    const listeners = new Set<() => void>();
    const connectionMock = {
      type: "cellular",
      effectiveType: "4g",
      saveData: true,
      addEventListener: (_event: string, cb: () => void) => {
        listeners.add(cb);
      },
      removeEventListener: (_event: string, cb: () => void) => {
        listeners.delete(cb);
      },
    };

    restorers.push(mockNavigatorProperty("connection", connectionMock));

    const caps = getDeviceCapabilities();
    expect(caps.supportsNetworkInfo).toBe(true);
    expect(caps.isCellular).toBe(true);
    expect(caps.connectionType).toBe("cellular");
    expect(caps.effectiveConnectionType).toBe("4g");
    expect(caps.saveData).toBe(true);
    expect(caps.isOnline).toBe(true);

    const { result } = renderHook(() => useDeviceCapabilities());
    const initialSnapshot = result.current;
    expect(initialSnapshot.isCellular).toBe(true);

    act(() => {
      connectionMock.type = "wifi";
      connectionMock.saveData = false;
      for (const listener of listeners) {
        listener();
      }
    });

    expect(result.current.isCellular).toBe(false);
    expect(result.current.connectionType).toBe("wifi");
    expect(result.current.saveData).toBe(false);

    act(() => {
      setNavigatorOnline(false);
    });
    expect(result.current.isOnline).toBe(false);
  });

  it("reports browser and hardware capabilities (PWA, share, vibrate, clipboard, notifications)", () => {
    setStandaloneDisplayMode(false);
    const shareFn = vi.fn<() => Promise<void>>(async () => undefined);
    const vibrateFn = vi.fn<() => boolean>(() => true);

    restorers.push(
      mockNavigatorProperty("share", shareFn),
      mockNavigatorProperty("vibrate", vibrateFn),
    );

    const caps = getDeviceCapabilities();
    expect(caps.isStandalonePwa).toBe(false);
    expect(caps.supportsShare).toBe(true);
    expect(caps.supportsVibration).toBe(true);
    expect(typeof caps.supportsClipboard).toBe("boolean");
    expect(typeof caps.supportsNotifications).toBe("boolean");
    expect(typeof caps.supportsServiceWorker).toBe("boolean");
    expect(typeof caps.supportsStorageEstimate).toBe("boolean");
  });
});
