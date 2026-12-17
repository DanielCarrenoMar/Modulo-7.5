import { closeModulo7Db } from "../lib/sync/db.ts";
import { setLastSyncedAt } from "../lib/platform/connectivity.ts";

type MediaQueryListener = (event: MediaQueryListEvent) => void;

let prefersDark = false;
let standaloneDisplayMode = true;
let darkMediaListeners: MediaQueryListener[] = [];
let standaloneMediaListeners: MediaQueryListener[] = [];

export function installMatchMediaMock(): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => {
      const isDarkQuery = query.includes("prefers-color-scheme: dark");
      const isStandaloneQuery = query.includes("display-mode: standalone");
      const addTargetListener = (listener: MediaQueryListener) => {
        if (isDarkQuery) {
          darkMediaListeners = [...darkMediaListeners, listener];
        } else if (isStandaloneQuery) {
          standaloneMediaListeners = [...standaloneMediaListeners, listener];
        }
      };
      const removeTargetListener = (listener: MediaQueryListener) => {
        if (isDarkQuery) {
          darkMediaListeners = darkMediaListeners.filter((item) => item !== listener);
        } else if (isStandaloneQuery) {
          standaloneMediaListeners = standaloneMediaListeners.filter((item) => item !== listener);
        }
      };
      const list = {
        media: query,
        get matches() {
          if (isDarkQuery) {
            return prefersDark;
          }
          if (isStandaloneQuery) {
            return standaloneDisplayMode;
          }
          return false;
        },
        onchange: null,
        addListener: (listener: MediaQueryListener) => {
          addTargetListener(listener);
        },
        removeListener: (listener: MediaQueryListener) => {
          removeTargetListener(listener);
        },
        addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
          if (typeof listener === "function") {
            addTargetListener(listener as MediaQueryListener);
          }
        },
        removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
          if (typeof listener === "function") {
            removeTargetListener(listener as MediaQueryListener);
          }
        },
        dispatchEvent: () => true,
      };
      return list as unknown as MediaQueryList;
    },
  });
}

export function setSystemPrefersDark(matches: boolean): void {
  prefersDark = matches;
  const event = {
    matches,
    media: "(prefers-color-scheme: dark)",
  } as MediaQueryListEvent;
  for (const listener of darkMediaListeners) {
    listener(event);
  }
}

export function resetSystemPrefersDark(): void {
  prefersDark = false;
  darkMediaListeners = [];
}

export function setStandaloneDisplayMode(matches: boolean): void {
  standaloneDisplayMode = matches;
  const event = {
    matches,
    media: "(display-mode: standalone)",
  } as MediaQueryListEvent;
  for (const listener of standaloneMediaListeners) {
    listener(event);
  }
}

export function resetStandaloneDisplayMode(): void {
  standaloneDisplayMode = true;
  standaloneMediaListeners = [];
}

export function setNavigatorOnline(online: boolean): void {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: online,
  });
  window.dispatchEvent(Reflect.construct(Event, [online ? "online" : "offline"]) as Event);
}

export function resetNavigatorOnline(): void {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: true,
  });
}

type ConnectionListener = () => void;
let connectionListeners: ConnectionListener[] = [];
let mockConnectionConfig: { type?: string; saveData?: boolean } | null = null;

const mockConnectionObject = {
  get type() {
    return mockConnectionConfig?.type;
  },
  get saveData() {
    return mockConnectionConfig?.saveData ?? false;
  },
  addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
    if (typeof listener === "function") {
      connectionListeners = [...connectionListeners, listener as ConnectionListener];
    }
  },
  removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
    if (typeof listener === "function") {
      connectionListeners = connectionListeners.filter((item) => item !== listener);
    }
  },
  addListener: (listener: ConnectionListener) => {
    connectionListeners = [...connectionListeners, listener];
  },
  removeListener: (listener: ConnectionListener) => {
    connectionListeners = connectionListeners.filter((item) => item !== listener);
  },
};

export function setNetworkConnection(config: { type?: string; saveData?: boolean } | null): void {
  mockConnectionConfig = config;
  Object.defineProperty(window.navigator, "connection", {
    configurable: true,
    value: config ? mockConnectionObject : undefined,
  });
  for (const listener of connectionListeners) {
    listener();
  }
  window.dispatchEvent(Reflect.construct(Event, ["online"]) as Event);
}

export function resetNetworkConnection(): void {
  mockConnectionConfig = null;
  connectionListeners = [];
  Object.defineProperty(window.navigator, "connection", {
    configurable: true,
    value: undefined,
  });
}

function deleteDatabaseAsync(name: string): Promise<void> {
  return Reflect.construct(Promise, [
    (resolve: () => void) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => {
        resolve();
      };
      request.onerror = () => {
        resolve();
      };
      request.onblocked = () => {
        resolve();
      };
    },
  ]) as Promise<void>;
}

export async function clearIndexedDbDatabases(): Promise<void> {
  closeModulo7Db();
  setLastSyncedAt(null);
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") {
    return;
  }
  const databases = await indexedDB.databases();
  await Promise.all(
    databases
      .map((entry) => entry.name)
      .filter((name): name is string => typeof name === "string" && name.length > 0)
      .map((name) => deleteDatabaseAsync(name)),
  );
}
