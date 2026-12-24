export interface CourseEvalDocumentAssociation {
  courseId: number;
  fileOrigin: string;
  documentTitle: string;
  sourceFingerprint: string;
  lastScannedAt: string;
  extractedCount: number;
}

const STORAGE_KEY = "modulo7:eval-document-associations:v1";

function safeGetStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function getCourseEvalAssociations(): Record<number, CourseEvalDocumentAssociation> {
  const storage = safeGetStorage();
  if (!storage) {
    return {};
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<number, CourseEvalDocumentAssociation> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const courseId = Number(key);
      if (!Number.isInteger(courseId) || courseId <= 0 || !value || typeof value !== "object") {
        continue;
      }
      const entry = value as Partial<CourseEvalDocumentAssociation>;
      if (typeof entry.fileOrigin !== "string" || entry.fileOrigin.trim().length === 0) {
        continue;
      }
      result[courseId] = {
        courseId,
        fileOrigin: entry.fileOrigin.trim(),
        documentTitle:
          typeof entry.documentTitle === "string" && entry.documentTitle.trim().length > 0
            ? entry.documentTitle.trim()
            : entry.fileOrigin.trim(),
        sourceFingerprint:
          typeof entry.sourceFingerprint === "string" ? entry.sourceFingerprint : "",
        lastScannedAt: typeof entry.lastScannedAt === "string" ? entry.lastScannedAt : "",
        extractedCount:
          typeof entry.extractedCount === "number" && Number.isFinite(entry.extractedCount)
            ? Math.max(0, Math.floor(entry.extractedCount))
            : 0,
      };
    }
    return result;
  } catch {
    return {};
  }
}

function persistAssociations(associations: Record<number, CourseEvalDocumentAssociation>): void {
  const storage = safeGetStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(associations));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveCourseEvalAssociation(association: CourseEvalDocumentAssociation): void {
  const current = getCourseEvalAssociations();
  current[association.courseId] = association;
  persistAssociations(current);
}

export function removeCourseEvalAssociation(courseId: number): void {
  const current = getCourseEvalAssociations();
  if (!(courseId in current)) {
    return;
  }
  Reflect.deleteProperty(current, courseId);
  persistAssociations(current);
}

export function clearCourseEvalAssociations(): void {
  const storage = safeGetStorage();
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
