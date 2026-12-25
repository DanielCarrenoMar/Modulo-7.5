import { useSyncExternalStore } from "react";

export type GraderVariant = "prod" | "debug";
export type GraderFileKind = "externalChanges" | "courses" | "grades";

export const GRADER_VARIANTS: readonly GraderVariant[] = ["prod", "debug"];
export const GRADER_FILE_KINDS: readonly GraderFileKind[] = ["externalChanges", "courses", "grades"];

export interface GraderFileSpec {
  readonly kind: GraderFileKind;
  readonly label: string;
  readonly fileName: string;
  readonly description: string;
}

export const GRADER_FILE_SPECS: Readonly<Record<GraderFileKind, GraderFileSpec>> = {
  externalChanges: {
    kind: "externalChanges",
    label: "Cambios externos",
    fileName: "external_changes.json",
    description: "Lectura y escritura (cola de operaciones hacia Grader).",
  },
  courses: {
    kind: "courses",
    label: "Materias",
    fileName: "courses.json",
    description: "Lectura para detectar qué materias ya existen.",
  },
  grades: {
    kind: "grades",
    label: "Evaluaciones",
    fileName: "grades.json",
    description: "Lectura para deduplicar, actualizar y validar el tope de 100%.",
  },
};

export interface GraderTargetConfig {
  readonly variant: GraderVariant;
  readonly label: string;
  readonly folderPath: string;
  readonly fileName: string;
}

export const GRADER_EXTERNAL_CHANGES_FILE_NAME = GRADER_FILE_SPECS.externalChanges.fileName;

export const GRADER_TARGETS: Readonly<Record<GraderVariant, GraderTargetConfig>> = {
  prod: {
    variant: "prod",
    label: "Grader",
    folderPath: "Grader com.app.grader/data",
    fileName: GRADER_EXTERNAL_CHANGES_FILE_NAME,
  },
  debug: {
    variant: "debug",
    label: "Grader Debug",
    folderPath: "Grader com.app.grader.debug/data",
    fileName: GRADER_EXTERNAL_CHANGES_FILE_NAME,
  },
};

export interface LinkedGraderFile {
  variant: GraderVariant;
  fileKind: GraderFileKind;
  fileId: string;
  name: string;
  mimeType: string;
  folderPath: string;
  linkedAt: string;
}

export interface LinkedGraderVariantFiles {
  externalChanges?: LinkedGraderFile;
  courses?: LinkedGraderFile;
  grades?: LinkedGraderFile;
}

export type LinkedGraderFilesMap = Partial<Record<GraderVariant, LinkedGraderVariantFiles>>;

export interface GraderSyncConfig {
  syncCoursesEnabled: boolean;
  syncEvaluationsEnabled: boolean;
  lastCoursesSyncAt: string | null;
  lastEvaluationsSyncAt: string | null;
}

export interface GraderPickerConfig {
  title: string;
  query: string;
  mimeTypes: string;
  expectedFileName: string;
  folderPath: string;
}

const GRADER_LINKED_FILES_KEY = "modulo7:grader-linked-files";
const GRADER_SYNC_CONFIG_KEY = "modulo7:grader-sync-config";

const DEFAULT_SYNC_CONFIG: GraderSyncConfig = {
  syncCoursesEnabled: false,
  syncEvaluationsEnabled: false,
  lastCoursesSyncAt: null,
  lastEvaluationsSyncAt: null,
};

type GraderListener = () => void;
let graderListeners: GraderListener[] = [];
let syncConfigListeners: GraderListener[] = [];

function notifyGraderListeners(): void {
  for (const listener of graderListeners) {
    listener();
  }
}

function notifySyncConfigListeners(): void {
  for (const listener of syncConfigListeners) {
    listener();
  }
}

export function subscribeGraderFiles(listener: GraderListener): () => void {
  graderListeners = [...graderListeners, listener];
  const onStorage = () => {
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    graderListeners = graderListeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function subscribeGraderSyncConfig(listener: GraderListener): () => void {
  syncConfigListeners = [...syncConfigListeners, listener];
  const onStorage = () => {
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    syncConfigListeners = syncConfigListeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
  };
}

let cachedRaw: string | null | undefined;
let cachedMap: LinkedGraderFilesMap = {};

let cachedSyncConfigRaw: string | null | undefined;
let cachedSyncConfig: GraderSyncConfig = DEFAULT_SYNC_CONFIG;

function isGraderFileKind(value: unknown): value is GraderFileKind {
  return value === "externalChanges" || value === "courses" || value === "grades";
}

function isValidLinkedFile(
  value: unknown,
  fallbackVariant: GraderVariant,
  fallbackKind: GraderFileKind,
): value is LinkedGraderFile {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<LinkedGraderFile>;
  const variant = candidate.variant === "prod" || candidate.variant === "debug"
    ? candidate.variant
    : fallbackVariant;
  const fileKind = isGraderFileKind(candidate.fileKind) ? candidate.fileKind : fallbackKind;
  return (
    (variant === "prod" || variant === "debug") &&
    isGraderFileKind(fileKind) &&
    typeof candidate.fileId === "string" &&
    candidate.fileId.length > 0 &&
    typeof candidate.name === "string" &&
    candidate.name.length > 0 &&
    typeof candidate.mimeType === "string" &&
    typeof candidate.folderPath === "string" &&
    typeof candidate.linkedAt === "string"
  );
}

function normalizeLinkedFile(
  value: unknown,
  variant: GraderVariant,
  fileKind: GraderFileKind,
): LinkedGraderFile | undefined {
  if (!isValidLinkedFile(value, variant, fileKind)) {
    return undefined;
  }
  return {
    ...value,
    variant,
    fileKind,
  };
}

function parseVariantFiles(
  rawVariant: unknown,
  variant: GraderVariant,
): { files: LinkedGraderVariantFiles; migrated: boolean } {
  if (!rawVariant || typeof rawVariant !== "object") {
    return { files: {}, migrated: false };
  }
  const record = rawVariant as Record<string, unknown>;

  // Formato legacy: { variant, fileId, name, mimeType, folderPath, linkedAt }
  if (typeof record.fileId === "string") {
    const legacyFile = normalizeLinkedFile(record, variant, "externalChanges");
    return {
      files: legacyFile ? { externalChanges: legacyFile } : {},
      migrated: legacyFile !== undefined,
    };
  }

  const files: LinkedGraderVariantFiles = {};
  for (const kind of GRADER_FILE_KINDS) {
    const normalized = normalizeLinkedFile(record[kind], variant, kind);
    if (normalized) {
      files[kind] = normalized;
    }
  }
  return { files, migrated: false };
}

function hasAnyLinkedFile(variantFiles: LinkedGraderVariantFiles | undefined): boolean {
  if (!variantFiles) {
    return false;
  }
  return Boolean(variantFiles.externalChanges || variantFiles.courses || variantFiles.grades);
}

export function getLinkedGraderFiles(): LinkedGraderFilesMap {
  const raw = localStorage.getItem(GRADER_LINKED_FILES_KEY);
  if (raw === cachedRaw) {
    return cachedMap;
  }
  cachedRaw = raw;
  if (!raw) {
    cachedMap = {};
    return cachedMap;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next: LinkedGraderFilesMap = {};
    let migratedAny = false;

    for (const variant of GRADER_VARIANTS) {
      const { files, migrated } = parseVariantFiles(parsed[variant], variant);
      if (migrated) {
        migratedAny = true;
      }
      if (hasAnyLinkedFile(files)) {
        next[variant] = files;
      }
    }

    if (migratedAny) {
      const serialized = JSON.stringify(next);
      localStorage.setItem(GRADER_LINKED_FILES_KEY, serialized);
      cachedRaw = serialized;
    }

    cachedMap = next;
    return cachedMap;
  } catch {
    cachedMap = {};
    return cachedMap;
  }
}

function writeLinkedGraderFiles(next: LinkedGraderFilesMap): void {
  localStorage.setItem(GRADER_LINKED_FILES_KEY, JSON.stringify(next));
  cachedRaw = undefined;
  notifyGraderListeners();
}

export function getLinkedGraderFile(
  variant: GraderVariant,
  fileKind: GraderFileKind = "externalChanges",
): LinkedGraderFile | null {
  return getLinkedGraderFiles()[variant]?.[fileKind] ?? null;
}

export function getLinkedGraderVariantFiles(variant: GraderVariant): LinkedGraderVariantFiles {
  return getLinkedGraderFiles()[variant] ?? {};
}

export function countLinkedFilesForVariant(variantFiles?: LinkedGraderVariantFiles): number {
  if (!variantFiles) {
    return 0;
  }
  return GRADER_FILE_KINDS.filter((kind) => Boolean(variantFiles[kind])).length;
}

export function isGraderVariantReady(
  variantFiles: LinkedGraderVariantFiles | undefined,
): variantFiles is Required<LinkedGraderVariantFiles> {
  return Boolean(variantFiles?.externalChanges && variantFiles.courses && variantFiles.grades);
}

export function getReadyGraderVariants(
  map: LinkedGraderFilesMap = getLinkedGraderFiles(),
): GraderVariant[] {
  return GRADER_VARIANTS.filter((variant) => isGraderVariantReady(map[variant]));
}

export function setLinkedGraderFile(file: Omit<LinkedGraderFile, "fileKind"> & {
  fileKind?: GraderFileKind;
}): void {
  const fileKind = file.fileKind ?? "externalChanges";
  const current = getLinkedGraderFiles();
  const variantFiles = current[file.variant] ?? {};
  writeLinkedGraderFiles({
    ...current,
    [file.variant]: {
      ...variantFiles,
      [fileKind]: {
        ...file,
        fileKind,
      },
    },
  });
}

export function clearLinkedGraderFile(
  variant: GraderVariant,
  fileKind: GraderFileKind = "externalChanges",
): void {
  const current = { ...getLinkedGraderFiles() };
  const variantFiles = current[variant];
  if (!variantFiles) {
    return;
  }
  const nextVariantFiles: LinkedGraderVariantFiles = { ...variantFiles };
  delete nextVariantFiles[fileKind];
  if (hasAnyLinkedFile(nextVariantFiles)) {
    current[variant] = nextVariantFiles;
  } else {
    delete current[variant];
  }
  writeLinkedGraderFiles(current);
}

export function replaceAllLinkedGraderFiles(next: LinkedGraderFilesMap): void {
  writeLinkedGraderFiles(next);
}

export function clearAllLinkedGraderFiles(): void {
  writeLinkedGraderFiles({});
}

export function useGraderLinkedFiles(): LinkedGraderFilesMap {
  return useSyncExternalStore(subscribeGraderFiles, getLinkedGraderFiles, () => ({}));
}

export function getGraderSyncConfig(): GraderSyncConfig {
  const raw = localStorage.getItem(GRADER_SYNC_CONFIG_KEY);
  if (raw === cachedSyncConfigRaw) {
    return cachedSyncConfig;
  }
  cachedSyncConfigRaw = raw;
  if (!raw) {
    cachedSyncConfig = DEFAULT_SYNC_CONFIG;
    return cachedSyncConfig;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<GraderSyncConfig>;
    cachedSyncConfig = {
      syncCoursesEnabled: Boolean(parsed.syncCoursesEnabled),
      syncEvaluationsEnabled: Boolean(parsed.syncEvaluationsEnabled),
      lastCoursesSyncAt:
        typeof parsed.lastCoursesSyncAt === "string" ? parsed.lastCoursesSyncAt : null,
      lastEvaluationsSyncAt:
        typeof parsed.lastEvaluationsSyncAt === "string" ? parsed.lastEvaluationsSyncAt : null,
    };
    return cachedSyncConfig;
  } catch {
    cachedSyncConfig = DEFAULT_SYNC_CONFIG;
    return cachedSyncConfig;
  }
}

export function updateGraderSyncConfig(patch: Partial<GraderSyncConfig>): GraderSyncConfig {
  const next: GraderSyncConfig = {
    ...getGraderSyncConfig(),
    ...patch,
  };
  const serialized = JSON.stringify(next);
  localStorage.setItem(GRADER_SYNC_CONFIG_KEY, serialized);
  cachedSyncConfigRaw = serialized;
  cachedSyncConfig = next;
  notifySyncConfigListeners();
  return next;
}

export function useGraderSyncConfig(): GraderSyncConfig {
  return useSyncExternalStore(
    subscribeGraderSyncConfig,
    getGraderSyncConfig,
    () => DEFAULT_SYNC_CONFIG,
  );
}

export function buildGraderPickerConfig(
  variant: GraderVariant,
  fileKind: GraderFileKind = "externalChanges",
): GraderPickerConfig {
  const target = GRADER_TARGETS[variant];
  const spec = GRADER_FILE_SPECS[fileKind];
  return {
    title: `Selecciona ${spec.fileName} en ${target.folderPath}`,
    query: spec.fileName,
    mimeTypes: "application/json",
    expectedFileName: spec.fileName,
    folderPath: target.folderPath,
  };
}
