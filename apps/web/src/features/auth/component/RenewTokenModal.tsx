import { MODULO7_SETTINGS_URL } from "@modulo7/shared";
import { useState, type FormEvent } from "react";
import { Card } from "../../../ui/Card.tsx";
import { getPatValidationErrorMessage, validateAndStorePat } from "../patValidation.ts";

interface RenewTokenModalProps {
  open: boolean;
  onDismiss: () => void;
  onRenewed: () => void;
  onLogout: () => void;
}

/** Prompts the user to replace an expired or revoked PAT without losing offline data. */
export function RenewTokenModal({
  open,
  onDismiss,
  onRenewed,
  onLogout,
}: RenewTokenModalProps) {
  const [tokenInput, setTokenInput] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);

  if (!open) {
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedToken = tokenInput.trim();
    if (!trimmedToken) {
      setErrorMessage("Este campo es requerido.");
      return;
    }

    setErrorMessage(null);
    setIsValidating(true);

    try {
      await validateAndStorePat(trimmedToken);
      setTokenInput("");
      onRenewed();
    } catch (error) {
      setErrorMessage(getPatValidationErrorMessage(error));
    } finally {
      setIsValidating(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="renew-token-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6 backdrop-blur-xs"
    >
      <Card className="w-full max-w-md space-y-4">
        <div className="space-y-1.5">
          <h2 id="renew-token-title" className="text-lg font-bold text-[var(--text-primary)]">
            Tu token de Módulo 7 venció
          </h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Tu PAT personal venció o fue revocado. Genera uno nuevo en{" "}
            <a
              href={MODULO7_SETTINGS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[var(--brand-secondary)] underline hover:text-[var(--brand-secondary-hover)]"
            >
              Configuración de perfil en Módulo 7
            </a>{" "}
            y pégalo aquí para seguir sincronizando. Tus datos guardados sin conexión se conservan.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="renew-pat-input"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              Nuevo PAT de Módulo 7
            </label>
            <input
              id="renew-pat-input"
              type="password"
              autoComplete="off"
              value={tokenInput}
              onChange={(event) => {
                setTokenInput(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
              placeholder="Pega tu nuevo PAT de Módulo 7"
              className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/20"
            />
          </div>

          {errorMessage ? (
            <p role="alert" className="text-xs font-medium text-[var(--danger)]">
              {errorMessage}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={isValidating}
            className="w-full rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {isValidating ? "Validando..." : "Guardar nuevo token"}
          </button>
        </form>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--surface-border)]/70 pt-3 text-xs">
          <button
            type="button"
            onClick={onDismiss}
            className="font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
          >
            Seguir sin conexión
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="font-medium text-[var(--danger)] transition hover:underline"
          >
            Cerrar sesión
          </button>
        </div>
      </Card>
    </div>
  );
}
