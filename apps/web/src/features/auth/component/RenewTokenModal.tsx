import { MODULO7_SETTINGS_URL } from "@modulo7/shared";
import { useState, type FormEvent } from "react";
import { Card } from "../../../component/Card.tsx";
import {
  getPatValidationErrorMessage,
  validateAndStorePat,
} from "../../../lib/auth/patValidation.ts";
import { PatField } from "./PatField.tsx";
import { PatSteps } from "./PatSteps.tsx";
import { Spinner } from "./Spinner.tsx";

interface RenewTokenModalProps {
  open: boolean;
  onDismiss: () => void;
  onRenewed: () => void;
  onLogout: () => void;
}

/** Prompts the user to replace an expired or revoked PAT without losing offline data. */
export function RenewTokenModal({ open, onDismiss, onRenewed, onLogout }: RenewTokenModalProps) {
  const [tokenInput, setTokenInput] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);

  if (!open) {
    return null;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void validateToken(tokenInput);
  }

  async function validateToken(rawToken: string) {
    const trimmedToken = rawToken.trim();
    if (!trimmedToken) {
      setErrorMessage("Pega tu nuevo token para continuar.");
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
    <dialog
      open
      aria-modal="true"
      aria-labelledby="renew-token-title"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none max-h-none items-end justify-center border-0 bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:px-4 sm:py-6"
    >
      <Card className="max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-b-none sm:rounded-b-2xl">
        <div className="space-y-1.5">
          <h2 id="renew-token-title" className="text-lg font-bold text-[var(--text-primary)]">
            Tu token de Módulo 7 venció
          </h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Genera uno nuevo y pégalo aquí. Tus datos guardados sin conexión se conservan.
          </p>
        </div>

        <a
          href={MODULO7_SETTINGS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-secondary)] transition hover:border-[var(--brand-secondary)]"
        >
          Abrir Módulo 7 para generar token ↗
        </a>

        <details className="group rounded-xl border border-[var(--surface-border)] px-3 py-2">
          <summary className="cursor-pointer list-none text-xs font-medium text-[var(--text-primary)] marker:hidden">
            <span className="inline-block transition group-open:rotate-90">›</span> ¿Cómo genero uno
            nuevo?
          </summary>
          <div className="pt-3">
            <PatSteps />
          </div>
        </details>

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <PatField
            id="renew-pat-input"
            label="Nuevo PAT de Módulo 7"

            value={tokenInput}
            disabled={isValidating}
            invalid={Boolean(errorMessage)}
            onChange={(value) => {
              setTokenInput(value);
              if (errorMessage) {
                setErrorMessage(null);
              }
            }}
            onPasteToken={(token) => void validateToken(token)}
          />

          {errorMessage ? (
            <p
              role="alert"
              className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2 text-xs font-medium text-[var(--danger)]"
            >
              {errorMessage}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={isValidating}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 py-3 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] active:scale-[0.99] disabled:opacity-70"
          >
            {isValidating ? (
              <>
                <Spinner /> Verificando...
              </>
            ) : (
              "Guardar nuevo token"
            )}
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
    </dialog>
  );
}
