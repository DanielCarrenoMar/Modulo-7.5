import { useSyncExternalStore } from "react";
import {
  getNotificationPermissionState,
  type NotificationPermissionState,
} from "../lib/push/pushApi.ts";
import {
  getNavigatorOnline,
  getNetworkConnectionInfo,
  isCellularConnection,
  isInstalledWebApp,
  isNetworkTypeSupported,
  subscribeInstalledWebApp,
  subscribeNetworkConnection,
} from "../lib/pwa/connectivity.ts";

export type DevicePlatform = "android" | "ios" | "desktop";
export type DeviceType = "phone" | "tablet" | "desktop";

export interface DeviceCapabilities {
  readonly platform: DevicePlatform;
  readonly deviceType: DeviceType;
  readonly isOnline: boolean;
  readonly supportsNetworkInfo: boolean;
  readonly connectionType: string | null;
  readonly effectiveConnectionType: string | null;
  readonly isCellular: boolean;
  readonly saveData: boolean;
  readonly isStandalonePwa: boolean;
  readonly hasTouch: boolean;
  readonly supportsNotifications: boolean;
  readonly notificationPermission: NotificationPermissionState;
  readonly supportsServiceWorker: boolean;
  readonly supportsPush: boolean;
  readonly supportsShare: boolean;
  readonly supportsVibration: boolean;
  readonly supportsClipboard: boolean;
  readonly supportsStorageEstimate: boolean;
}

const SERVER_FALLBACK_CAPABILITIES: DeviceCapabilities = {
  platform: "desktop",
  deviceType: "desktop",
  isOnline: true,
  supportsNetworkInfo: false,
  connectionType: null,
  effectiveConnectionType: null,
  isCellular: false,
  saveData: false,
  isStandalonePwa: false,
  hasTouch: false,
  supportsNotifications: false,
  notificationPermission: "unsupported",
  supportsServiceWorker: false,
  supportsPush: false,
  supportsShare: false,
  supportsVibration: false,
  supportsClipboard: false,
  supportsStorageEstimate: false,
};

let cachedSnapshot: DeviceCapabilities | null = null;

function readNavigator(): (Navigator & { userAgentData?: { mobile?: boolean } }) | null {
  if (typeof navigator === "undefined") {
    return null;
  }
  return navigator as Navigator & { userAgentData?: { mobile?: boolean } };
}

/** Detects the host OS family from User-Agent and touch/platform signals (never screen size). */
export function detectDevicePlatform(): DevicePlatform {
  const nav = readNavigator();
  if (!nav) {
    return "desktop";
  }

  const userAgent = nav.userAgent ?? "";
  if (/android/i.test(userAgent)) {
    return "android";
  }

  if (
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (nav.platform === "MacIntel" && nav.maxTouchPoints > 1)
  ) {
    return "ios";
  }

  return "desktop";
}

/** Classifies the device type from UA/platform signals without using viewport dimensions. */
export function detectDeviceType(platform: DevicePlatform = detectDevicePlatform()): DeviceType {
  const nav = readNavigator();
  const userAgent = nav?.userAgent ?? "";

  if (platform === "ios") {
    const isIpad =
      /iPad/i.test(userAgent) || (nav?.platform === "MacIntel" && (nav?.maxTouchPoints ?? 0) > 1);
    return isIpad ? "tablet" : "phone";
  }

  if (platform === "android") {
    return /mobile/i.test(userAgent) ? "phone" : "tablet";
  }

  if (nav?.userAgentData?.mobile === true) {
    return "phone";
  }

  return "desktop";
}

function hasTouchSupport(): boolean {
  const nav = readNavigator();
  if (nav && typeof nav.maxTouchPoints === "number" && nav.maxTouchPoints > 0) {
    return true;
  }
  return typeof window !== "undefined" && "ontouchstart" in window;
}

/** Returns a snapshot of all device, network/data, PWA, and browser capabilities. */
export function getDeviceCapabilities(): DeviceCapabilities {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return SERVER_FALLBACK_CAPABILITIES;
  }

  const nav = readNavigator();
  const platform = detectDevicePlatform();
  const deviceType = detectDeviceType(platform);
  const connection = getNetworkConnectionInfo();
  const supportsServiceWorker = Boolean(nav && "serviceWorker" in nav && nav.serviceWorker);
  const supportsNotifications = Boolean("Notification" in window && window.Notification);

  return {
    platform,
    deviceType,
    isOnline: getNavigatorOnline(),
    supportsNetworkInfo: isNetworkTypeSupported(),
    connectionType: connection.type,
    effectiveConnectionType: connection.effectiveType,
    isCellular: isCellularConnection(),
    saveData: connection.saveData,
    isStandalonePwa: isInstalledWebApp(),
    hasTouch: hasTouchSupport(),
    supportsNotifications,
    notificationPermission: getNotificationPermissionState(),
    supportsServiceWorker,
    supportsPush: supportsServiceWorker && "PushManager" in window,
    supportsShare: typeof nav?.share === "function",
    supportsVibration: typeof nav?.vibrate === "function",
    supportsClipboard: typeof nav?.clipboard !== "undefined",
    supportsStorageEstimate: typeof nav?.storage?.estimate === "function",
  };
}

function areCapabilitiesEqual(a: DeviceCapabilities, b: DeviceCapabilities): boolean {
  return (
    a.platform === b.platform &&
    a.deviceType === b.deviceType &&
    a.isOnline === b.isOnline &&
    a.supportsNetworkInfo === b.supportsNetworkInfo &&
    a.connectionType === b.connectionType &&
    a.effectiveConnectionType === b.effectiveConnectionType &&
    a.isCellular === b.isCellular &&
    a.saveData === b.saveData &&
    a.isStandalonePwa === b.isStandalonePwa &&
    a.hasTouch === b.hasTouch &&
    a.supportsNotifications === b.supportsNotifications &&
    a.notificationPermission === b.notificationPermission &&
    a.supportsServiceWorker === b.supportsServiceWorker &&
    a.supportsPush === b.supportsPush &&
    a.supportsShare === b.supportsShare &&
    a.supportsVibration === b.supportsVibration &&
    a.supportsClipboard === b.supportsClipboard &&
    a.supportsStorageEstimate === b.supportsStorageEstimate
  );
}

function getDeviceCapabilitiesSnapshot(): DeviceCapabilities {
  const next = getDeviceCapabilities();
  if (cachedSnapshot && areCapabilitiesEqual(cachedSnapshot, next)) {
    return cachedSnapshot;
  }
  cachedSnapshot = next;
  return next;
}

/** Subscribes to changes in dynamic device capabilities (network/data, online state, PWA install). */
export function subscribeDeviceCapabilities(listener: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const unsubNetwork = subscribeNetworkConnection(listener);
  const unsubInstalled = subscribeInstalledWebApp(listener);
  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      listener();
    }
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    unsubNetwork();
    unsubInstalled();
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

/** React hook returning reactive device capabilities without coupling to screen dimensions. */
export function useDeviceCapabilities(): DeviceCapabilities {
  return useSyncExternalStore(
    subscribeDeviceCapabilities,
    getDeviceCapabilitiesSnapshot,
    () => SERVER_FALLBACK_CAPABILITIES,
  );
}
