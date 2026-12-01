export interface AssignmentUploadValidationResult {
  validFiles: File[];
  rejectedFiles: Array<{
    file: File;
    reason: string;
  }>;
}

function normalizeExtension(ext: string): string {
  return ext.trim().replace(/^\.+/, "").toLowerCase();
}

function extractFileExtension(fileName: string): string | null {
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return null;
  }
  return fileName.slice(lastDot + 1).toLowerCase();
}

export function validateAssignmentUploadFiles(
  files: File[],
  allowedExtensions?: string[],
): AssignmentUploadValidationResult {
  const normalizedAllowed = (allowedExtensions ?? [])
    .map(normalizeExtension)
    .filter((ext) => ext.length > 0);

  if (normalizedAllowed.length === 0) {
    return {
      validFiles: [...files],
      rejectedFiles: [],
    };
  }

  const allowedSet = new Set(normalizedAllowed);
  const validFiles: File[] = [];
  const rejectedFiles: Array<{ file: File; reason: string }> = [];
  const allowedDisplay = normalizedAllowed.map((ext) => `.${ext}`).join(", ");

  for (const file of files) {
    const ext = extractFileExtension(file.name);
    if (ext && allowedSet.has(ext)) {
      validFiles.push(file);
    } else {
      rejectedFiles.push({
        file,
        reason: `Extensión no permitida. Permitidas: ${allowedDisplay}`,
      });
    }
  }

  return { validFiles, rejectedFiles };
}
