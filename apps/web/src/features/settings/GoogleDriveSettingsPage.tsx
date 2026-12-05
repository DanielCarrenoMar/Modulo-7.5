import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "../../lib/toast/toastStore.ts";
import {
  GOOGLE_DRIVE_ROOT_FOLDER_NAME,
  GOOGLE_DRIVE_SCOPE,
  clearStoredGoogleDriveOAuthState,
  exchangeGoogleDriveAuthCode,
  fetchGoogleDriveAuthUrl,
  getGoogleDriveRedirectUri,
  getStoredGoogleDriveOAuthState,
  setStoredGoogleDriveDuplicationEnabled,
  setStoredGoogleDriveLimitMb,
  setStoredGoogleDriveSession,
  useGoogleDriveDuplicationEnabled,
  useGoogleDriveLimitMb,
  useGoogleDriveSession,
} from "../../lib/googleDrive/driveClient.ts";
import { Card } from "../../ui/Card.tsx";

export function GoogleDriveSettingsPage() {
  const session = useGoogleDriveSession();
  const duplicationEnabled = useGoogleDriveDuplicationEnabled();
  const driveLimitMb = useGoogleDriveLimitMb();

  const [searchParams, setSearchParams] = useSearchParams();
  const [showLoginPrompt, setShowLoginPrompt] = useState(false);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const [isStartingAuth, setIsStartingAuth] = useState(false);
  const handledCodeRef = useRef<string | null>(null);

  const isSessionActive = session !== null;
  const isCompletingAuth = Boolean(searchParams.get("code")) && !isSessionActive;

  useEffect(() => {
    const oauthError = searchParams.get("error");
    const code = searchParams.get("code");
    if (oauthError) {
      clearStoredGoogleDriveOAuthState();
      setSearchParams({}, { replace: true });
      toast.error("No se completó la autorización con Google Drive.");
      return;
    }

    if (!code || handledCodeRef.current === code) {
      return;
    }

    const expectedState = getStoredGoogleDriveOAuthState();
    const returnedState = searchParams.get("state");
    if (expectedState && returnedState !== expectedState) {
      clearStoredGoogleDriveOAuthState();
      setSearchParams({}, { replace: true });
      toast.error("La respuesta de Google Drive no coincide con la sesión iniciada.");
      return;
    }

    handledCodeRef.current = code;
    void exchangeGoogleDriveAuthCode(code, getGoogleDriveRedirectUri())
      .then((newSession) => {
        clearStoredGoogleDriveOAuthState();
        setStoredGoogleDriveSession(newSession);
        setShowLoginPrompt(false);
        setSearchParams({}, { replace: true });
        toast.info("Google Drive conectado correctamente.");
      })
      .catch(() => {
        clearStoredGoogleDriveOAuthState();
        setSearchParams({}, { replace: true });
        toast.error("No se pudo completar la conexión con Google Drive.");
      });
  }, [searchParams, setSearchParams]);

  async function handleStartLogin(): Promise<void> {
    setIsStartingAuth(true);
    try {
      const url = await fetchGoogleDriveAuthUrl();
      setAuthUrl(url);
      setShowLoginPrompt(true);
    } catch {
      setShowLoginPrompt(true);
      toast.error("No se pudo iniciar la conexión con Google Drive.");
    } finally {
      setIsStartingAuth(false);
    }
  }

  function handleLogout(): void {
    setStoredGoogleDriveSession(null);
    setStoredGoogleDriveDuplicationEnabled(false);
  }

  function handleToggleDuplication(): void {
    if (duplicationEnabled) {
      setStoredGoogleDriveDuplicationEnabled(false);
      return;
    }
    if (!isSessionActive) {
      void handleStartLogin();
      return;
    }
    setStoredGoogleDriveDuplicationEnabled(true);
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[var(--text-primary)]">Sesión de Google Drive</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {isSessionActive ? "Sesión activa" : "Sesión inactiva"}
              {session?.email ? ` (${session.email})` : ""}
            </p>
          </div>

          {isSessionActive ? (
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)]"
            >
              Cerrar sesión
            </button>
          ) : (
            <button
              type="button"
              disabled={isStartingAuth || isCompletingAuth}
              onClick={() => {
                void handleStartLogin();
              }}
              className="rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
            >
              {isCompletingAuth ? "Conectando..." : "Conectar Google Drive"}
            </button>
          )}
        </div>
        <p className="text-[11px] text-[var(--text-secondary)]">
          Alcance mínimo solicitado: <code>{GOOGLE_DRIVE_SCOPE}</code>. Todos los documentos se
          organizan dentro de la carpeta raíz <strong>{GOOGLE_DRIVE_ROOT_FOLDER_NAME}</strong>.
        </p>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="drive-duplication-switch"
              className="block cursor-pointer text-sm font-semibold text-[var(--text-primary)]"
            >
              Duplicar documentos en Google Drive
            </label>
            <p className="text-xs text-[var(--text-secondary)]">
              Sincroniza copias de tus documentos dentro de la carpeta raíz evitando re-subidas
              innecesarias.
            </p>
          </div>
          <button
            id="drive-duplication-switch"
            type="button"
            role="switch"
            aria-checked={duplicationEnabled}
            aria-label="Duplicar documentos en Google Drive"
            onClick={handleToggleDuplication}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
              duplicationEnabled ? "bg-[var(--brand-primary)]" : "bg-[var(--surface-border)]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition ${
                duplicationEnabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
          <span>Límite máximo por archivo en Google Drive (MB)</span>
          <input
            type="number"
            min={0}
            step={1}
            value={driveLimitMb}
            onChange={(e) => {
              setStoredGoogleDriveLimitMb(Number(e.target.value));
            }}
            className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
          />
          <span className="block text-[11px] text-[var(--text-secondary)]">
            Este límite es independiente del límite de almacenamiento local en IndexedDB.
          </span>
        </label>
      </Card>

      {showLoginPrompt ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="google-drive-login-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="w-full max-w-md space-y-3">
            <h2
              id="google-drive-login-title"
              className="text-lg font-bold text-[var(--text-primary)]"
            >
              Conectar tu cuenta de Google Drive
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Para duplicar documentos en Google Drive primero debes iniciar sesión con el alcance{" "}
              <code>drive.file</code>.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowLoginPrompt(false);
                }}
                className="rounded-xl border border-[var(--surface-border)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
              >
                Cerrar
              </button>
              {authUrl ? (
                <a
                  href={authUrl}
                  className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)]"
                >
                  Continuar con Google
                </a>
              ) : null}
            </div>
          </Card>
        </dialog>
      ) : null}
    </div>
  );
}
