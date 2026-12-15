import { useState, type FormEvent } from "react";
import { Modulo7Logo } from "../../component/Modulo7Logo.tsx";
import { Card } from "../../component/Card.tsx";
import { PatField } from "./component/PatField.tsx";
import { PatSteps } from "./component/PatSteps.tsx";
import { Spinner } from "./component/Spinner.tsx";
import { getPatValidationErrorMessage, validateAndStorePat } from "../../lib/auth/patValidation.ts";

export function OnboardingPage() {
  const [tokenInput, setTokenInput] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void validateToken(tokenInput);
  }

  async function validateToken(rawToken: string) {
    const trimmedToken = rawToken.trim();
    if (!trimmedToken) {
      setErrorMessage("Pega tu token para continuar.");
      return;
    }

    setErrorMessage(null);
    setIsValidating(true);

    try {
      await validateAndStorePat(trimmedToken);
    } catch (error) {
      setErrorMessage(getPatValidationErrorMessage(error));
    } finally {
      setIsValidating(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 bg-[var(--surface-bg)] px-5 py-10 text-[var(--text-primary)]">
      <header className="flex flex-col items-center gap-3 text-center">
        <Modulo7Logo className="h-14 w-14" />
        <h1 className="text-2xl font-bold tracking-tight">Módulo 7.5</h1>
      </header>

      <Card className="space-y-5">
        <PatSteps />

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <PatField
            id="pat-token-input"
            label="Tu token de Módulo 7"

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
              "Conectar con Módulo 7"
            )}
          </button>
        </form>
      </Card>

      <p className="text-center text-[11px] text-[var(--text-secondary)]">
        🔒 Nunca enviamos tu token a terceros. Puedes revocarlo cuando quieras desde Módulo 7.
      </p>
    </main>
  );
}
