import type { EvaluationCandidate } from "@modulo7/shared";

export interface CandidateFileInput {
  id: string;
  filename: string;
  displayName?: string;
  contentType?: string;
  downloaded?: boolean;
  blob?: Blob;
  textContent?: string;
}

export interface CandidatePageInput {
  id: string;
  title: string;
  html: string;
}

export interface CandidateDetectionInput {
  courseId: number;
  syllabusHtml?: string | null;
  pages?: CandidatePageInput[];
  files?: CandidateFileInput[];
  scanOnDemandFileIds?: string[];
  extractPdfText?: (blob: Blob, fileId: string) => Promise<string>;
}

export function detectDateSignals(_text: string): string[] {
  throw new Error("Not implemented: detectDateSignals");
}

export function rankEvaluationCandidates(
  _input: CandidateDetectionInput,
): Promise<EvaluationCandidate[]> {
  return Promise.reject(new Error("Not implemented: rankEvaluationCandidates"));
}
