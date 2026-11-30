import type { AiProviderConfig, StructuredExtractionResult } from "@modulo7/shared";

export interface AiExtractionDocument {
  id: string;
  title: string;
  content: string;
}

export interface AiExtractionRequestOptions {
  fetchImpl?: typeof fetch;
  workerBaseUrl?: string;
}

export function requestAiEvaluationExtraction(
  _config: AiProviderConfig,
  _documents: AiExtractionDocument[],
  _options?: AiExtractionRequestOptions,
): Promise<StructuredExtractionResult> {
  return Promise.reject(new Error("Not implemented: requestAiEvaluationExtraction"));
}
