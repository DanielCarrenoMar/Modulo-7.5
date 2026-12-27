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
    description: "Lectura para deduplicar evaluaciones existentes y validar el tope de 100%.",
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
  variant?: GraderVariant;
  fileKind: GraderFileKind;
  fileId: string;
  name: string;
  mimeType: string;
  folderPath?: string;
  linkedAt: string;
}

export interface LinkedGraderVariantFiles {
  externalChanges?: LinkedGraderFile;
  courses?: LinkedGraderFile;
  grades?: LinkedGraderFile;
}

export type LinkedGraderFilesMap = Partial<Record<GraderVariant, LinkedGraderVariantFiles>>;

export interface GraderIntegration {
  id: string;
  label: string;
  variant?: GraderVariant;
  files: LinkedGraderVariantFiles;
  createdAt: string;
}

export type ReadyGraderIntegration = GraderIntegration & {
  files: Required<LinkedGraderVariantFiles>;
};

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

const GRADER_INTEGRATIONS_KEY = "modulo7:grader-integrations";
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

let cachedIntegrationsRaw: string | null | undefined;
let cachedLegacyRaw: string | null | undefined;
let cachedIntegrations: GraderIntegration[] = [];
let cachedMap: LinkedGraderFilesMap = {};

let cachedSyncConfigRaw: string | null | undefined;
let cachedSyncConfig: GraderSyncConfig = DEFAULT_SYNC_CONFIG;

function isGraderFileKind(value: unknown): value is GraderFileKind {
  return value === "externalChanges" || value === "courses" || value === "grades";
}

function isGraderVariant(value: unknown): value is GraderVariant {
  return value === "prod" || value === "debug";
}

function normalizeLinkedFile(
  value: unknown,
  fallbackKind: GraderFileKind,
  fallbackVariant?: GraderVariant,
): LinkedGraderFile | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const candidate = value as Partial<LinkedGraderFile>;
  if (
    typeof candidate.fileId !== "string" ||
    candidate.fileId.length === 0 ||
    typeof candidate.name !== "string" ||
    candidate.name.length === 0
  ) {
    return undefined;
  }
  const fileKind = isGraderFileKind(candidate.fileKind) ? candidate.fileKind : fallbackKind;
  const variant = isGraderVariant(candidate.variant) ? candidate.variant : fallbackVariant;
  const mimeType = typeof candidate.mimeType === "string" ? candidate.mimeType : "application/json";
  const linkedAt =
    typeof candidate.linkedAt === "string" && candidate.linkedAt.length > 0
      ? candidate.linkedAt
      : new Date().toISOString();
  const folderPath =
    typeof candidate.folderPath === "string"
      ? candidate.folderPath
      : variant
        ? GRADER_TARGETS[variant].folderPath
        : undefined;

  return {
    ...(variant ? { variant } : {}),
    fileKind,
    fileId: candidate.fileId,
    name: candidate.name,
    mimeType,
    ...(folderPath ? { folderPath } : {}),
    linkedAt,
  };
}

function parseVariantFiles(
  rawVariant: unknown,
  fallbackVariant?: GraderVariant,
): LinkedGraderVariantFiles {
  if (!rawVariant || typeof rawVariant !== "object") {
    return {};
  }
  const record = rawVariant as Record<string, unknown>;

  // Formato legacy de un único archivo: { variant, fileId, name, mimeType, folderPath, linkedAt }
  if (typeof record.fileId === "string") {
    const legacyFile = normalizeLinkedFile(record, "externalChanges", fallbackVariant);
    return legacyFile ? { externalChanges: legacyFile } : {};
  }

  const files: LinkedGraderVariantFiles = {};
  for (const kind of GRADER_FILE_KINDS) {
    const normalized = normalizeLinkedFile(record[kind], kind, fallbackVariant);
    if (normalized) {
      files[kind] = normalized;
    }
  }
  return files;
}

function hasAnyLinkedFile(variantFiles: LinkedGraderVariantFiles | undefined): boolean {
  if (!variantFiles) {
    return false;
  }
  return Boolean(variantFiles.externalChanges || variantFiles.courses || variantFiles.grades);
}

function parseStoredIntegrations(raw: string): GraderIntegration[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const result: GraderIntegration[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const candidate = item as Partial<GraderIntegration>;
      const id =
        typeof candidate.id === "string" && candidate.id.trim().length > 0
          ? candidate.id.trim()
          : crypto.randomUUID();
      const variant = isGraderVariant(candidate.variant) ? candidate.variant : undefined;
      const label =
        typeof candidate.label === "string" && candidate.label.trim().length > 0
          ? candidate.label.trim()
          : variant
            ? GRADER_TARGETS[variant].label
            : `Grader ${result.length + 1}`;
      const files = parseVariantFiles(candidate.files, variant);
      const createdAt =
        typeof candidate.createdAt === "string" && candidate.createdAt.length > 0
          ? candidate.createdAt
          : new Date().toISOString();
      result.push({
        id,
        label,
        ...(variant ? { variant } : {}),
        files,
        createdAt,
      });
    }
    return result;
  } catch {
    return [];
  }
}

function migrateLegacyLinkedFiles(rawLegacy: string): GraderIntegration[] {
  try {
    const parsed = JSON.parse(rawLegacy) as Record<string, unknown>;
    const migrated: GraderIntegration[] = [];
    for (const variant of GRADER_VARIANTS) {
      const files = parseVariantFiles(parsed[variant], variant);
      if (!hasAnyLinkedFile(files)) {
        continue;
      }
      const firstLinkedAt =
        files.externalChanges?.linkedAt ??
        files.courses?.linkedAt ??
        files.grades?.linkedAt ??
        new Date().toISOString();
      migrated.push({
        id: variant,
        label: GRADER_TARGETS[variant].label,
        variant,
        files,
        createdAt: firstLinkedAt,
      });
    }
    return migrated;
  } catch {
    return [];
  }
}

function buildLinkedMapFromIntegrations(integrations: readonly GraderIntegration[]): LinkedGraderFilesMap {
  const map: LinkedGraderFilesMap = {};
  for (const integration of integrations) {
    const targetVariant =
      integration.variant ??
      (!map.prod ? "prod" : !map.debug ? "debug" : undefined);
    if (!targetVariant || map[targetVariant]) {
      continue;
    }
    if (hasAnyLinkedFile(integration.files)) {
      map[targetVariant] = integration.files;
    }
  }
  return map;
}

function writeGraderIntegrations(next: GraderIntegration[]): void {
  const serialized = JSON.stringify(next);
  localStorage.setItem(GRADER_INTEGRATIONS_KEY, serialized);
  localStorage.removeItem(GRADER_LINKED_FILES_KEY);
  cachedIntegrationsRaw = serialized;
  cachedLegacyRaw = null;
  cachedIntegrations = next;
  cachedMap = buildLinkedMapFromIntegrations(next);
  notifyGraderListeners();
}

export function getGraderIntegrations(): readonly GraderIntegration[] {
  const raw = localStorage.getItem(GRADER_INTEGRATIONS_KEY);
  const rawLegacy = localStorage.getItem(GRADER_LINKED_FILES_KEY);
  if (raw === cachedIntegrationsRaw && rawLegacy === cachedLegacyRaw) {
    return cachedIntegrations;
  }

  cachedIntegrationsRaw = raw;
  cachedLegacyRaw = rawLegacy;

  if (raw !== null) {
    cachedIntegrations = parseStoredIntegrations(raw);
    cachedMap = buildLinkedMapFromIntegrations(cachedIntegrations);
    return cachedIntegrations;
  }

  if (rawLegacy) {
    const migrated = migrateLegacyLinkedFiles(rawLegacy);
    if (migrated.length > 0) {
      const serialized = JSON.stringify(migrated);
      localStorage.setItem(GRADER_INTEGRATIONS_KEY, serialized);
      localStorage.removeItem(GRADER_LINKED_FILES_KEY);
      cachedIntegrationsRaw = serialized;
      cachedLegacyRaw = null;
      cachedIntegrations = migrated;
      cachedMap = buildLinkedMapFromIntegrations(migrated);
      return cachedIntegrations;
    }
  }

  cachedIntegrations = [];
  cachedMap = {};
  return cachedIntegrations;
}

export function useGraderIntegrations(): readonly GraderIntegration[] {
  return useSyncExternalStore(subscribeGraderFiles, getGraderIntegrations, () => []);
}

export function countLinkedFilesForVariant(variantFiles?: LinkedGraderVariantFiles): number {
  if (!variantFiles) {
    return 0;
  }
  return GRADER_FILE_KINDS.filter((kind) => Boolean(variantFiles[kind])).length;
}

export function countIntegrationFiles(integration: GraderIntegration): number {
  return countLinkedFilesForVariant(integration.files);
}

export function isGraderVariantReady(
  variantFiles: LinkedGraderVariantFiles | undefined,
): variantFiles is Required<LinkedGraderVariantFiles> {
  return Boolean(variantFiles?.externalChanges && variantFiles.courses && variantFiles.grades);
}

export function isGraderIntegrationReady(
  integration: GraderIntegration,
): integration is ReadyGraderIntegration {
  return isGraderVariantReady(integration.files);
}

export function getReadyGraderIntegrations(
  integrations: readonly GraderIntegration[] = getGraderIntegrations(),
): ReadyGraderIntegration[] {
  return integrations.filter(isGraderIntegrationReady);
}

export function getNextGraderIntegrationLabel(
  existing: readonly GraderIntegration[] = getGraderIntegrations(),
  detectedVariant?: GraderVariant | null,
): string {
  const existingLabels = new Set(existing.map((item) => item.label.trim().toLowerCase()));
  const baseLabel = detectedVariant ? GRADER_TARGETS[detectedVariant].label : "Grader";
  if (!existingLabels.has(baseLabel.toLowerCase())) {
    return baseLabel;
  }
  let suffix = 2;
  while (existingLabels.has(`${baseLabel} ${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return `${baseLabel} ${suffix}`;
}

export function addGraderIntegration(input: {
  id?: string;
  label?: string;
  variant?: GraderVariant | null;
  files?: LinkedGraderVariantFiles;
}): GraderIntegration {
  const current = [...getGraderIntegrations()];
  const variant = input.variant ?? undefined;
  const label =
    input.label?.trim() || getNextGraderIntegrationLabel(current, variant);
  const integration: GraderIntegration = {
    id: input.id?.trim() || crypto.randomUUID(),
    label,
    ...(variant ? { variant } : {}),
    files: input.files ? { ...input.files } : {},
    createdAt: new Date().toISOString(),
  };
  writeGraderIntegrations([...current, integration]);
  return integration;
}

export function upsertGraderIntegrationFiles(
  integrationId: string,
  filesPatch: LinkedGraderVariantFiles,
  options?: { label?: string; variant?: GraderVariant | null },
): GraderIntegration | null {
  const current = [...getGraderIntegrations()];
  const index = current.findIndex((item) => item.id === integrationId);
  if (index === -1) {
    return null;
  }
  const existing = current[index];
  if (!existing) {
    return null;
  }
  const nextVariant = options?.variant ?? existing.variant;
  const updated: GraderIntegration = {
    ...existing,
    ...(options?.label?.trim() ? { label: options.label.trim() } : {}),
    ...(nextVariant ? { variant: nextVariant } : {}),
    files: {
      ...existing.files,
      ...filesPatch,
    },
  };
  current[index] = updated;
  writeGraderIntegrations(current);
  return updated;
}

export function renameGraderIntegration(integrationId: string, nextLabel: string): void {
  const trimmed = nextLabel.trim();
  if (!trimmed) {
    return;
  }
  const current = [...getGraderIntegrations()];
  const index = current.findIndex((item) => item.id === integrationId);
  if (index === -1) {
    return;
  }
  const existing = current[index];
  if (!existing) {
    return;
  }
  current[index] = {
    ...existing,
    label: trimmed,
  };
  writeGraderIntegrations(current);
}

export function removeGraderIntegration(integrationId: string): void {
  const current = getGraderIntegrations();
  const next = current.filter((item) => item.id !== integrationId);
  if (next.length === current.length) {
    return;
  }
  writeGraderIntegrations(next);
}

export function clearAllGraderIntegrations(): void {
  writeGraderIntegrations([]);
}

// --- Compatibilidad con helpers existentes basados en variantes ---

export function getLinkedGraderFiles(): LinkedGraderFilesMap {
  getGraderIntegrations();
  return cachedMap;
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

export function getReadyGraderVariants(
  map: LinkedGraderFilesMap = getLinkedGraderFiles(),
): GraderVariant[] {
  return GRADER_VARIANTS.filter((variant) => isGraderVariantReady(map[variant]));
}

export function setLinkedGraderFile(
  file: Omit<LinkedGraderFile, "fileKind"> & {
    variant: GraderVariant;
    fileKind?: GraderFileKind;
  },
): void {
  const fileKind = file.fileKind ?? "externalChanges";
  const current = [...getGraderIntegrations()];
  const index = current.findIndex(
    (item) => item.variant === file.variant || item.id === file.variant,
  );
  const normalizedFile: LinkedGraderFile = {
    ...file,
    fileKind,
  };
  if (index >= 0) {
    const existing = current[index];
    if (existing) {
      current[index] = {
        ...existing,
        variant: file.variant,
        files: {
          ...existing.files,
          [fileKind]: normalizedFile,
        },
      };
    }
  } else {
    current.push({
      id: file.variant,
      label: GRADER_TARGETS[file.variant].label,
      variant: file.variant,
      files: {
        [fileKind]: normalizedFile,
      },
      createdAt: file.linkedAt || new Date().toISOString(),
    });
  }
  writeGraderIntegrations(current);
}

export function clearLinkedGraderFile(
  variant: GraderVariant,
  fileKind: GraderFileKind = "externalChanges",
): void {
  const current = [...getGraderIntegrations()];
  const index = current.findIndex((item) => item.variant === variant || item.id === variant);
  if (index === -1) {
    return;
  }
  const existing = current[index];
  if (!existing) {
    return;
  }
  const nextFiles: LinkedGraderVariantFiles = { ...existing.files };
  delete nextFiles[fileKind];
  if (hasAnyLinkedFile(nextFiles)) {
    current[index] = { ...existing, files: nextFiles };
  } else {
    current.splice(index, 1);
  }
  writeGraderIntegrations(current);
}

export function replaceAllLinkedGraderFiles(next: LinkedGraderFilesMap): void {
  const integrations: GraderIntegration[] = [];
  for (const variant of GRADER_VARIANTS) {
    const variantFiles = next[variant];
    if (!variantFiles || !hasAnyLinkedFile(variantFiles)) {
      continue;
    }
    integrations.push({
      id: variant,
      label: GRADER_TARGETS[variant].label,
      variant,
      files: variantFiles,
      createdAt: new Date().toISOString(),
    });
  }
  writeGraderIntegrations(integrations);
}

export function clearAllLinkedGraderFiles(): void {
  clearAllGraderIntegrations();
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
