export interface AssignmentUploadValidationResult {
  validFiles: File[];
  rejectedFiles: Array<{
    file: File;
    reason: string;
  }>;
}

export function validateAssignmentUploadFiles(
  _files: File[],
  _allowedExtensions?: string[],
): AssignmentUploadValidationResult {
  throw new Error("Not implemented: validateAssignmentUploadFiles");
}
