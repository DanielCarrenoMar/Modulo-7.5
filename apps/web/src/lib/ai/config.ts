import type { AiProviderConfig } from "@modulo7/shared";

export function getStoredAiProviderConfig(): AiProviderConfig | null {
  throw new Error("Not implemented: getStoredAiProviderConfig");
}

export function saveAiProviderConfig(_config: AiProviderConfig): void {
  throw new Error("Not implemented: saveAiProviderConfig");
}

export function clearAiProviderConfig(): void {
  throw new Error("Not implemented: clearAiProviderConfig");
}

export function useAiProviderConfig(): AiProviderConfig | null {
  throw new Error("Not implemented: useAiProviderConfig");
}
