import type {
  AiProviderConfig,
  EvaluationCandidate,
  LocalAiEvaluation,
  StructuredExtractionResult,
} from "@modulo7/shared";
import type { AiExtractionDocument } from "../../lib/ai/providers.ts";

export interface AiEvaluationExtractorModalProps {
  courseId: number;
  courseName: string;
  courseColor?: string;
  candidates: EvaluationCandidate[];
  providerConfig: AiProviderConfig;
  extractEvaluations: (
    config: AiProviderConfig,
    documents: AiExtractionDocument[],
  ) => Promise<StructuredExtractionResult>;
  onSaved?: (evaluations: LocalAiEvaluation[]) => void;
  onClose?: () => void;
}

export function AiEvaluationExtractorModal(_props: AiEvaluationExtractorModalProps): null {
  throw new Error("Not implemented: AiEvaluationExtractorModal");
}
