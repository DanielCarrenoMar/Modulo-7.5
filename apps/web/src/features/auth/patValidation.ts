import { createCanvasRepository } from "../../repository/canvasRepository.ts";
import { isCanvasApiError } from "../../lib/canvas/errors.ts";
import { setStoredPat } from "../../lib/storage/preferences.ts";

/** Validates a PAT against Canvas `/users/self/profile` and persists it locally. */
export async function validateAndStorePat(rawToken: string): Promise<void> {
  const trimmedToken = rawToken.trim();
  await createCanvasRepository(trimmedToken).getProfile();
  setStoredPat(trimmedToken);
}

/** Maps a PAT validation error into a user-facing Spanish message. */
export function getPatValidationErrorMessage(error: unknown): string {
  if (isCanvasApiError(error) && error.kind === "unauthorized") {
    return "PAT inválido o rechazado por Módulo 7. Verifica que esté activo.";
  }
  return "Error al comprobar la conexión con Módulo 7. Intenta nuevamente.";
}
