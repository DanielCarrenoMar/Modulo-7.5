import { render, screen } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { App } from "../App.tsx";

type MediaQueryListener = (event: MediaQueryListEvent) => void;

let prefersDark = false;
let mediaListeners: MediaQueryListener[] = [];

export function installMatchMediaMock(): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => {
      const isDarkQuery = query.includes("prefers-color-scheme: dark");
      const list = {
        media: query,
        get matches() {
          return isDarkQuery ? prefersDark : false;
        },
        onchange: null,
        addListener: (listener: MediaQueryListener) => {
          mediaListeners = [...mediaListeners, listener];
        },
        removeListener: (listener: MediaQueryListener) => {
          mediaListeners = mediaListeners.filter((item) => item !== listener);
        },
        addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
          if (typeof listener === "function") {
            mediaListeners = [...mediaListeners, listener as MediaQueryListener];
          }
        },
        removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
          if (typeof listener === "function") {
            mediaListeners = mediaListeners.filter((item) => item !== listener);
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
  for (const listener of mediaListeners) {
    listener(event);
  }
}

export function resetSystemPrefersDark(): void {
  prefersDark = false;
  mediaListeners = [];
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
  const tokenInput = screen.getByLabelText(/token|pat/i);
  await user.clear(tokenInput);
  await user.type(tokenInput, token);
  await user.click(
    screen.getByRole("button", { name: /guardar|conectar|validar|continuar|entrar|iniciar/i }),
  );
  await screen.findByText("Ingeniería de Software II");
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
