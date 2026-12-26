export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType: string;
}

export interface GoogleDriveFilePickerOptions {
  accessToken: string;
  title: string;
  query: string;
  mimeTypes?: string;
  developerKey?: string;
  appId?: string;
  multiSelect?: boolean;
}

interface PickerResponseDocument {
  id?: string;
  name?: string;
  mimeType?: string;
}

interface PickerResponse {
  action: string;
  docs?: PickerResponseDocument[];
}

interface GoogleDocsViewInstance {
  setIncludeFolders: (include: boolean) => GoogleDocsViewInstance;
  setSelectFolderEnabled: (enabled: boolean) => GoogleDocsViewInstance;
  setMimeTypes: (mimeTypes: string) => GoogleDocsViewInstance;
  setQuery: (query: string) => GoogleDocsViewInstance;
  setMode: (mode: string) => GoogleDocsViewInstance;
}

interface GooglePickerBuilderInstance {
  addView: (view: GoogleDocsViewInstance) => GooglePickerBuilderInstance;
  setOAuthToken: (token: string) => GooglePickerBuilderInstance;
  setDeveloperKey: (key: string) => GooglePickerBuilderInstance;
  setAppId: (appId: string) => GooglePickerBuilderInstance;
  setTitle: (title: string) => GooglePickerBuilderInstance;
  setCallback: (callback: (data: PickerResponse) => void) => GooglePickerBuilderInstance;
  enableFeature: (feature: string) => GooglePickerBuilderInstance;
  build: () => { setVisible: (visible: boolean) => void };
}

interface GooglePickerNamespace {
  ViewId: {
    DOCS: string;
  };
  DocsViewMode: {
    LIST: string;
  };
  Action: {
    PICKED: string;
    CANCEL: string;
  };
  Feature: {
    NAV_HIDDEN: string;
    MULTISELECT_ENABLED: string;
  };
  DocsView: new (viewId: string) => GoogleDocsViewInstance;
  PickerBuilder: new () => GooglePickerBuilderInstance;
}

interface GapiNamespace {
  load: (api: string, options: { callback: () => void; onerror?: () => void }) => void;
}

declare global {
  interface Window {
    gapi?: GapiNamespace;
    google?: {
      picker?: GooglePickerNamespace;
    };
  }
}

const GOOGLE_API_SCRIPT_SRC = "https://apis.google.com/js/api.js";

let pickerLoadPromise: Promise<GooglePickerNamespace> | null = null;

export class GooglePickerConfigError extends Error {
  readonly code = "GOOGLE_PICKER_NOT_CONFIGURED";

  constructor(
    message: string = "Falta configurar VITE_GOOGLE_API_KEY para abrir Google Picker.",
  ) {
    super(message);
    this.name = "GooglePickerConfigError";
  }
}

export function getGooglePickerDeveloperKey(): string | undefined {
  const value = import.meta.env.VITE_GOOGLE_API_KEY;
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

export function getGooglePickerAppId(): string | undefined {
  const value = import.meta.env.VITE_GOOGLE_APP_ID;
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      if (window.gapi) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Failed to load Google API script")), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener(
      "error",
      () => reject(new Error("Failed to load Google API script")),
      { once: true },
    );
    document.head.appendChild(script);
  });
}

export function loadGooglePickerApi(): Promise<GooglePickerNamespace> {
  if (window.google?.picker) {
    return Promise.resolve(window.google.picker);
  }
  if (pickerLoadPromise) {
    return pickerLoadPromise;
  }

  pickerLoadPromise = (async () => {
    await loadScriptOnce(GOOGLE_API_SCRIPT_SRC);
    const gapi = window.gapi;
    if (!gapi) {
      throw new Error("Google API client (gapi) unavailable after script load");
    }

    await new Promise<void>((resolve, reject) => {
      gapi.load("picker", {
        callback: () => resolve(),
        onerror: () => reject(new Error("Failed to load Google Picker library")),
      });
    });

    const picker = window.google?.picker;
    if (!picker) {
      throw new Error("Google Picker namespace unavailable after load");
    }
    return picker;
  })().catch((err) => {
    pickerLoadPromise = null;
    throw err;
  });

  return pickerLoadPromise;
}

export async function openGoogleDriveMultiFilePicker(
  options: GoogleDriveFilePickerOptions,
): Promise<PickedDriveFile[]> {
  const developerKey = options.developerKey ?? getGooglePickerDeveloperKey();
  const appId = options.appId ?? getGooglePickerAppId();

  if (!developerKey) {
    throw new GooglePickerConfigError();
  }
  if (!appId) {
    throw new GooglePickerConfigError(
      "Falta configurar VITE_GOOGLE_APP_ID para otorgar permisos drive.file en Google Picker.",
    );
  }

  const pickerApi = await loadGooglePickerApi();

  return new Promise<PickedDriveFile[]>((resolve) => {
    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false)
      .setMode(pickerApi.DocsViewMode.LIST);

    if (options.query) {
      view.setQuery(options.query);
    }

    if (options.mimeTypes) {
      view.setMimeTypes(options.mimeTypes);
    }

    const builder = new pickerApi.PickerBuilder()
      .addView(view)
      .setOAuthToken(options.accessToken)
      .setDeveloperKey(developerKey)
      .setAppId(appId)
      .setTitle(options.title)
      .enableFeature(pickerApi.Feature.MULTISELECT_ENABLED)
      .setCallback((data) => {
        if (data.action === pickerApi.Action.PICKED) {
          const picked = (data.docs ?? [])
            .filter((doc): doc is { id: string; name: string; mimeType?: string } =>
              Boolean(doc.id && doc.name),
            )
            .map((doc) => ({
              id: doc.id,
              name: doc.name,
              mimeType: doc.mimeType ?? "application/json",
            }));
          resolve(picked);
          return;
        }
        if (data.action === pickerApi.Action.CANCEL) {
          resolve([]);
        }
      });

    builder.build().setVisible(true);
  });
}

export async function openGoogleDriveFilePicker(
  options: GoogleDriveFilePickerOptions,
): Promise<PickedDriveFile | null> {
  const developerKey = options.developerKey ?? getGooglePickerDeveloperKey();
  const appId = options.appId ?? getGooglePickerAppId();

  if (!developerKey) {
    throw new GooglePickerConfigError();
  }
  if (!appId) {
    throw new GooglePickerConfigError(
      "Falta configurar VITE_GOOGLE_APP_ID para otorgar permisos drive.file en Google Picker.",
    );
  }

  const pickerApi = await loadGooglePickerApi();

  return new Promise<PickedDriveFile | null>((resolve) => {
    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false)
      .setQuery(options.query)
      .setMode(pickerApi.DocsViewMode.LIST);

    if (options.mimeTypes) {
      view.setMimeTypes(options.mimeTypes);
    }

    const builder = new pickerApi.PickerBuilder()
      .addView(view)
      .setOAuthToken(options.accessToken)
      .setDeveloperKey(developerKey)
      .setAppId(appId)
      .setTitle(options.title)
      .setCallback((data) => {
        if (data.action === pickerApi.Action.PICKED) {
          const doc = data.docs?.[0];
          if (doc?.id && doc.name) {
            resolve({
              id: doc.id,
              name: doc.name,
              mimeType: doc.mimeType ?? "application/json",
            });
            return;
          }
          resolve(null);
          return;
        }
        if (data.action === pickerApi.Action.CANCEL) {
          resolve(null);
        }
      });

    builder.build().setVisible(true);
  });
}
