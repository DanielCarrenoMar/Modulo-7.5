import { useSyncExternalStore } from "react";

export type GraderVariant = "prod" | "debug";

export interface GraderTargetConfig {
  readonly variant: GraderVariant;
  readonly label: string;
  readonly folderPath: string;
  readonly fileName: string;
}

export const GRADER_EXTERNAL_CHANGES_FILE_NAME = "external_changes.json";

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
  fileId: string;
  name: string;
  mimeType: string;
  folderPath: string;
  linkedAt: string;
}

export type LinkedGraderFilesMap = Partial<Record<GraderVariant, LinkedGraderFile>>;

export interface GraderPickerConfig {
  title: string;
  query: string;
  mimeTypes: string;
  expectedFileName: string;
  folderPath: string;
}

const GRADER_LINKED_FILES_KEY = "modulo7:grader-linked-files";

type GraderListener = () => void;
let graderListeners: GraderListener[] = [];

function notifyGraderListeners(): void {
  for (const listener of graderListeners) {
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

let cachedRaw: string | null | undefined;
let cachedMap: LinkedGraderFilesMap = {};

function isValidLinkedFile(value: unknown): value is LinkedGraderFile {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<LinkedGraderFile>;
  return (
    (candidate.variant === "prod" || candidate.variant === "debug") &&
    typeof candidate.fileId === "string" &&
    candidate.fileId.length > 0 &&
    typeof candidate.name === "string" &&
    candidate.name.length > 0 &&
    typeof candidate.mimeType === "string" &&
    typeof candidate.folderPath === "string" &&
    typeof candidate.linkedAt === "string"
  );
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
    if (isValidLinkedFile(parsed.prod)) {
      next.prod = parsed.prod;
    }
    if (isValidLinkedFile(parsed.debug)) {
      next.debug = parsed.debug;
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

export function getLinkedGraderFile(variant: GraderVariant): LinkedGraderFile | null {
  return getLinkedGraderFiles()[variant] ?? null;
}

export function setLinkedGraderFile(file: LinkedGraderFile): void {
  const current = getLinkedGraderFiles();
  writeLinkedGraderFiles({
    ...current,
    [file.variant]: file,
  });
}

export function clearLinkedGraderFile(variant: GraderVariant): void {
  const current = { ...getLinkedGraderFiles() };
  delete current[variant];
  writeLinkedGraderFiles(current);
}

export function useGraderLinkedFiles(): LinkedGraderFilesMap {
  return useSyncExternalStore(subscribeGraderFiles, getLinkedGraderFiles, () => ({}));
}

export function buildGraderPickerConfig(variant: GraderVariant): GraderPickerConfig {
  const target = GRADER_TARGETS[variant];
  return {
    title: `Selecciona ${target.fileName} en ${target.folderPath}`,
    query: target.fileName,
    mimeTypes: "application/json",
    expectedFileName: target.fileName,
    folderPath: target.folderPath,
  };
}
