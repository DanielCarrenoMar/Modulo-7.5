import { MODULO7_SETTINGS_URL } from "@modulo7/shared";
import { useState, type FormEvent } from "react";
import { Modulo7Logo } from "../../components/Modulo7Logo.tsx";
import { createCanvasClient } from "../../lib/canvas/client.ts";
import { isCanvasApiError } from "../../lib/canvas/errors.ts";
import { setStoredPat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";

export function OnboardingPage() {
  const [tokenInput, setTokenInput] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);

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
      await createCanvasClient(trimmedToken).getProfile();
      setStoredPat(trimmedToken);
    } catch (error) {
      if (isCanvasApiError(error) && error.kind === "unauthorized") {
        setErrorMessage("PAT inválido o rechazado por Módulo 7. Verifica que esté activo.");
      } else {
        setErrorMessage("Error al comprobar la conexión con Módulo 7. Intenta nuevamente.");
      }
    } finally {
      setIsValidating(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 bg-[var(--surface-bg)] px-5 py-10 text-[var(--text-primary)]">
      <header className="flex flex-col items-center gap-3 text-center">
        <Modulo7Logo className="h-14 w-14" />
        <h1 className="text-2xl font-bold tracking-tight">modulo 7.5</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Conecta tu cuenta de la UCAB con tu PAT personal almacenado solo en tu dispositivo.
        </p>
      </header>

      <Card className="space-y-4">
        <div className="space-y-2 text-xs text-[var(--text-secondary)]">
          <p className="font-semibold text-[var(--text-primary)]">¿Cómo obtener tu PAT?</p>
          <ol className="list-decimal space-y-1 pl-4">
            <li>
              Abre{" "}
              <a
                href={MODULO7_SETTINGS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[var(--brand-secondary)] underline hover:text-[var(--brand-secondary-hover)]"
              >
                Configuración de perfil en Módulo 7
              </a>
              .
            </li>
            <li>En «Integraciones aprobadas», genera una nueva clave de acceso.</li>
            <li>Copia la clave generada y pégala aquí abajo.</li>
          </ol>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="pat-token-input"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              PAT de Módulo 7
            </label>
            <input
              id="pat-token-input"
              type="password"
              autoComplete="off"
              value={tokenInput}
              onChange={(event) => {
                setTokenInput(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
              placeholder="Pega tu PAT de Módulo 7"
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
            {isValidating ? "Validando..." : "Conectar con Módulo 7"}
          </button>
        </form>
      </Card>
    </main>
  );
}
