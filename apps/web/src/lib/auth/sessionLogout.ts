import { cancelAllRevalidations, clearQueryCache } from "../canvas/cacheService.ts";
import { clearAiProviderConfig } from "../domain/aiConfig.ts";
import { setMcpBridgeConfig } from "../mcp/mcpBridge.ts";
import { deleteServerSyncOnWorker } from "../platform/pushApi.ts";
import { clearAllOfflineStorage } from "../sync/db.ts";
import { cancelInFlightAutoOfflineSync, cancelInFlightOfflineSync } from "../sync/syncState.ts";
import { getStoredPat, setStoredFeedToken, setStoredPat } from "./canvasSession.ts";
import { googleSession } from "./googleSession.ts";
import { clearMcpSession } from "./mcpSession.ts";

export async function unsubscribeBrowserWebPush(): Promise<void> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !navigator.serviceWorker
  ) {
    return;
  }
  try {
    const registration =
      typeof navigator.serviceWorker.getRegistration === "function"
        ? await navigator.serviceWorker.getRegistration()
        : await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<undefined>((resolve) => {
              setTimeout(() => resolve(undefined), 1500);
            }),
          ]);
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      await subscription.unsubscribe();
    }
  } catch {
    // Ignore push manager failures when clearing local session state.
  }
}

export async function logoutAndWipeLocalData(): Promise<void> {
  cancelAllRevalidations();
  cancelInFlightOfflineSync();
  cancelInFlightAutoOfflineSync();

  await unsubscribeBrowserWebPush();

  try {
    await clearAllOfflineStorage();
  } catch {
    // Continue wiping remaining credentials even if IndexedDB is unavailable.
  }

  clearAiProviderConfig();
  googleSession.setStored(null);
  googleSession.clearOAuthState();
  setStoredFeedToken(null);
  clearMcpSession();
  setMcpBridgeConfig({ enabled: false });

  try {
    sessionStorage.clear();
  } catch {
    // Ignore storage unavailability.
  }

  setStoredPat(null);
  clearQueryCache();
}

export async function wipeLocalAndRemoteData(): Promise<{ remoteDeleted: boolean }> {
  const token = getStoredPat();
  let remoteDeleted = false;

  if (token) {
    await deleteServerSyncOnWorker(token);
    remoteDeleted = true;
  }

  await logoutAndWipeLocalData();
  return { remoteDeleted };
}
