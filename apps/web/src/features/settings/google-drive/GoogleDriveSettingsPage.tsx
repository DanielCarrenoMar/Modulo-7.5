import { useEffect, useRef, useState } from "react";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import { useSearchParams } from "react-router";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { googleSession, useGoogleSession } from "../../../lib/auth/googleSession.ts";
import { driveRepository } from "../../../lib/sync/driveRepository.ts";
import {
  setStoredGoogleDriveDuplicationEnabled,
  setStoredGoogleDriveLimitMb,
  useGoogleDriveDuplicationEnabled,
  useGoogleDriveLimitMb,
} from "../../../lib/sync/driveService.ts";
import { clearAllLinkedGraderFiles } from "../../../lib/sync/graderService.ts";
import { usePat } from "../../../lib/auth/canvasSession.ts";
import { Card } from "../../../component/Card.tsx";

const DRIVE_PENDING_DUPLICATION_KEY = "modulo7:google-drive-pending-duplication";

function setPendingDriveDuplication(pending: boolean): void {
  try {
    if (pending) {
      sessionStorage.setItem(DRIVE_PENDING_DUPLICATION_KEY, "true");
    } else {
      sessionStorage.removeItem(DRIVE_PENDING_DUPLICATION_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

function consumePendingDriveDuplication(): boolean {
  try {
    const pending = sessionStorage.getItem(DRIVE_PENDING_DUPLICATION_KEY) === "true";
    sessionStorage.removeItem(DRIVE_PENDING_DUPLICATION_KEY);
    return pending;
  } catch {
    return false;
  }
}

export function GoogleDriveSettingsPage() {
  const token = usePat() ?? "";
  const session = useGoogleSession();
  const duplicationEnabled = useGoogleDriveDuplicationEnabled();
  const driveLimitMb = useGoogleDriveLimitMb();

  const [searchParams, setSearchParams] = useSearchParams();
  const [isStartingAuth, setIsStartingAuth] = useState(false);
  const handledCodeRef = useRef<string | null>(null);

  const isSessionActive = session !== null;
  const isCompletingAuth = Boolean(searchParams.get("code")) && !isSessionActive;

  useEffect(() => {
    const oauthError = searchParams.get("error");
    const code = searchParams.get("code");
    if (oauthError) {
      googleSession.clearOAuthState();
      setPendingDriveDuplication(false);
      setSearchParams({}, { replace: true });
      toast.error("No se completó el inicio de sesión con Google.");
      return;
    }

    if (!code || handledCodeRef.current === code) {
      return;
    }

    const expectedState = googleSession.getOAuthState();
    const returnedState = searchParams.get("state");
    if (!expectedState || !returnedState || returnedState !== expectedState) {
      googleSession.clearOAuthState();
      setPendingDriveDuplication(false);
      setSearchParams({}, { replace: true });
      toast.error("La respuesta de Google no coincide con la sesión iniciada.");
      return;
    }

    handledCodeRef.current = code;
    void googleSession
      .exchangeAuthCode(code, googleSession.getRedirectUri())
      .then((newSession) => {
        googleSession.clearOAuthState();
        googleSession.setStored(newSession);
        setSearchParams({}, { replace: true });
        toast.info("Sesión de Google iniciada correctamente.");
        if (consumePendingDriveDuplication()) {
          setStoredGoogleDriveDuplicationEnabled(true);
          if (token) {
            if (driveRepository.canRunAutoSync()) {
              void driveRepository.syncAllFavoriteCourses(token);
            } else {
              toast.info(
                "Duplicación activada. La sincronización a Drive esperará a que tengas Wi-Fi.",
              );
            }
          }
        }
      })
      .catch(() => {
        googleSession.clearOAuthState();
        setPendingDriveDuplication(false);
        setSearchParams({}, { replace: true });
        toast.error("No se pudo iniciar sesión con Google.");
      });
  }, [searchParams, setSearchParams, token]);

  async function handleStartLogin(): Promise<void> {
    setIsStartingAuth(true);
    try {
      const url = await googleSession.fetchAuthUrl();
      window.location.assign(url);
    } catch {
      toast.error("No se pudo iniciar la conexión con Google.");
    } finally {
      setIsStartingAuth(false);
    }
  }

  function handleLogout(): void {
    setPendingDriveDuplication(false);
    googleSession.setStored(null);
    setStoredGoogleDriveDuplicationEnabled(false);
    clearAllLinkedGraderFiles();
  }

  function handleToggleDuplication(): void {
    if (duplicationEnabled) {
      setPendingDriveDuplication(false);
      setStoredGoogleDriveDuplicationEnabled(false);
      return;
    }
    if (!isSessionActive) {
      setPendingDriveDuplication(true);
      void handleStartLogin();
      return;
    }
    setStoredGoogleDriveDuplicationEnabled(true);
    if (token) {
      if (driveRepository.canRunAutoSync()) {
        void driveRepository.syncAllFavoriteCourses(token);
      } else {
        toast.info("Duplicación activada. La sincronización a Drive esperará a que tengas Wi-Fi.");
      }
    }
  }

  return (
    <PageLayout
      title="Servicios de Google"
      isSubmodule
      backTo="/settings"
      forceBackTo
      contentWidth="narrow"
    >
      <div className="space-y-4">
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Cuenta de Google</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {isSessionActive ? "Sesión activa" : "Sesión inactiva"}
                {session?.email ? ` (${session.email})` : ""}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                Conecta tu cuenta de Google para usar Gemini Notebook y Google Drive.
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
                {isCompletingAuth ? "Conectando..." : "Iniciar sesión con Google"}
              </button>
            )}
          </div>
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
          </label>
        </Card>
      </div>
    </PageLayout>
  );
}
