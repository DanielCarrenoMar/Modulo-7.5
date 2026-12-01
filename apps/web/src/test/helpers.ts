import { render, screen } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createElement } from "react";
import { App } from "../App.tsx";
import { mswServer } from "./msw.ts";

export { createMinimalPdfBytes, createMinimalPngBytes } from "./msw.ts";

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

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

export function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = Reflect.construct(Promise, [
    (res: (value: T | PromiseLike<T>) => void, rej: (reason?: unknown) => void) => {
      resolve = res;
      reject = rej;
    },
  ]) as Promise<T>;

  return { promise, resolve, reject };
}

export async function authenticateWithPat(
  user: ReturnType<typeof userEvent.setup>,
  token = "pat-ucab-valid-token",
) {
  const view = render(createElement(App));
  await user.click(screen.getByRole("button", { name: /entendido, continuar/i }));
  const tokenInput = screen.getByLabelText(/token|pat/i);
  await user.clear(tokenInput);
  await user.type(tokenInput, token);
  await user.click(
    screen.getByRole("button", { name: /guardar|conectar|validar|continuar|entrar|iniciar/i }),
  );
  await screen.findByText("Ingeniería de Software II", undefined, { timeout: 5000 });
  return view;
}

export function queryLinkOrButton(namePattern: RegExp): HTMLElement | null {
  return (
    screen.queryByRole("link", { name: namePattern }) ??
    screen.queryByRole("button", { name: namePattern }) ??
    screen.queryByRole("tab", { name: namePattern })
  );
}

export function getLinkOrButton(namePattern: RegExp): HTMLElement {
  const match = queryLinkOrButton(namePattern);
  if (!match) {
    throw Error(`Could not find link, button, or tab matching ${String(namePattern)}`);
  }
  return match;
}

export interface CapturedDownload {
  content: string;
  filename: string | null;
}

export function setupIcsDownloadCapture() {
  const blobsByUrl: Record<string, Blob> = {};
  const createdAnchors: HTMLAnchorElement[] = [];
  let lastClickedAnchor: HTMLAnchorElement | null = null;
  let counter = 0;

  const originalCreateObjectUrl = URL.createObjectURL;
  const originalRevokeObjectUrl = URL.revokeObjectURL;
  const originalCreateElement = document.createElement.bind(document);

  URL.createObjectURL = (obj: Blob | MediaSource): string => {
    counter += 1;
    const mockUrl = `blob:modulo7-test-${counter}`;
    if (obj instanceof Blob) {
      blobsByUrl[mockUrl] = obj;
    }
    return mockUrl;
  };

  URL.revokeObjectURL = () => {};

  document.createElement = ((tagName: string, options?: ElementCreationOptions) => {
    const element = originalCreateElement(tagName, options);
    if (tagName.toLowerCase() === "a") {
      const anchor = element as HTMLAnchorElement;
      createdAnchors.push(anchor);
      anchor.click = () => {
        lastClickedAnchor = anchor;
      };
    }
    return element;
  }) as typeof document.createElement;

  const onDocumentClick = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target.closest("a") : null;
    if (!target) {
      return;
    }
    const href = target.getAttribute("href") ?? "";
    if (
      target.hasAttribute("download") ||
      href.startsWith("blob:") ||
      href.startsWith("data:text/calendar")
    ) {
      event.preventDefault();
      lastClickedAnchor = target as HTMLAnchorElement;
    }
  };

  document.addEventListener("click", onDocumentClick, true);

  async function readBlobText(blob: Blob): Promise<string> {
    if (typeof blob.text === "function") {
      return blob.text();
    }
    const response = Reflect.construct(Response, [blob]) as Response;
    return response.text();
  }

  async function getDownloadedIcs(): Promise<CapturedDownload> {
    const anchor =
      lastClickedAnchor ??
      [...createdAnchors]
        .reverse()
        .find((item) => item.hasAttribute("download") || Boolean(item.getAttribute("href")));

    const href = anchor?.getAttribute("href") ?? "";
    const filename = anchor?.getAttribute("download") ?? null;

    if (href.startsWith("blob:") && blobsByUrl[href]) {
      return {
        content: await readBlobText(blobsByUrl[href]),
        filename,
      };
    }

    if (href.startsWith("data:")) {
      const commaIndex = href.indexOf(",");
      if (commaIndex !== -1) {
        const meta = href.slice(0, commaIndex);
        const payload = href.slice(commaIndex + 1);
        const content = meta.includes(";base64") ? atob(payload) : decodeURIComponent(payload);
        return { content, filename };
      }
    }

    const fallbackBlob = Object.values(blobsByUrl).at(-1);
    if (fallbackBlob) {
      return {
        content: await readBlobText(fallbackBlob),
        filename,
      };
    }

    throw Error("No .ics download was triggered");
  }

  function restore(): void {
    document.removeEventListener("click", onDocumentClick, true);
    document.createElement = originalCreateElement;
    URL.createObjectURL = originalCreateObjectUrl;
    URL.revokeObjectURL = originalRevokeObjectUrl;
  }

  return { getDownloadedIcs, restore };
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

function isBinaryPayload(value: unknown, depth = 0): boolean {
  if (depth > 2 || value === null || value === undefined) {
    return false;
  }
  if (value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return true;
  }
  if (typeof value !== "object") {
    return false;
  }
  const record = value as Record<string, unknown>;
  for (const key of ["blob", "data", "content", "bytes", "file"]) {
    if (key in record && isBinaryPayload(record[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

export function installQuotaExceededOnBlobWrites(): () => void {
  if (typeof IDBObjectStore === "undefined") {
    return () => {};
  }

  const prototype = IDBObjectStore.prototype;
  const originalPut = prototype.put;
  const originalAdd = prototype.add;

  function wrapWriteMethod<T extends typeof originalPut>(originalMethod: T): T {
    return Reflect.construct(Proxy, [
      originalMethod,
      {
        apply(target: T, thisArg: IDBObjectStore, argArray: unknown[]) {
          const storeName = typeof thisArg?.name === "string" ? thisArg.name : "";
          const value = argArray[0];
          if (/blob/i.test(storeName) || isBinaryPayload(value)) {
            throw Reflect.construct(DOMException, [
              "Storage quota exceeded",
              "QuotaExceededError",
            ]) as DOMException;
          }
          return Reflect.apply(target, thisArg, argArray);
        },
      },
    ]) as T;
  }

  prototype.put = wrapWriteMethod(originalPut);
  prototype.add = wrapWriteMethod(originalAdd);

  return () => {
    prototype.put = originalPut;
    prototype.add = originalAdd;
  };
}

export interface TrackedNetworkRequest {
  method: string;
  url: string;
  authorization: string | null;
}

export function createNetworkRequestTracker() {
  let requests: TrackedNetworkRequest[] = [];

  const onRequestStart = ({ request }: { request: Request }) => {
    requests = [
      ...requests,
      {
        method: request.method,
        url: request.url,
        authorization: request.headers.get("Authorization"),
      },
    ];
  };

  mswServer.events.on("request:start", onRequestStart);

  return {
    getRequests: (): TrackedNetworkRequest[] => [...requests],
    clear: () => {
      requests = [];
    },
    stop: () => {
      mswServer.events.removeListener("request:start", onRequestStart);
    },
  };
}

export function blockAllCanvasNetworkRequests(): void {
  mswServer.use(http.all("*/canvas/*", () => HttpResponse.error()));
}
