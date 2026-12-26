import { useState } from "react";
import { ArrowsClockwise, CheckCircle, WarningCircle } from "@phosphor-icons/react";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import { Card } from "../../../component/Card.tsx";
import { GraderLogo } from "../../../component/GraderLogo.tsx";
import {
  googleSession,
  GoogleSessionExpiredError,
  useGoogleSession,
} from "../../../lib/auth/googleSession.ts";
import {
  getReadyGraderVariants,
  GRADER_TARGETS,
  updateGraderSyncConfig,
  useGraderLinkedFiles,
  useGraderSyncConfig,
} from "../../../lib/sync/graderService.ts";
import {
  syncCurrentCoursesToGrader,
  syncEvaluationsToGrader,
} from "../../../lib/sync/graderSyncService.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { SettingsGroup } from "../component/SettingsShared.tsx";

const MISSING_GRADER_DRIVE_MESSAGE =
  "Primero tienes que activar la opción de sincronización con Google Drive en Grader.";

function formatSyncTime(iso: string | null): string | null {
  if (!iso) {
    return null;
  }
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return null;
  }
  return new Date(parsed).toLocaleString("es-VE", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function formatVariantsLabel(variants: readonly ("prod" | "debug")[]): string {
  return variants.map((variant) => GRADER_TARGETS[variant].label).join(" y ");
}

export function GraderSettingsPage() {
  const session = useGoogleSession();
  const linkedFiles = useGraderLinkedFiles();
  const syncConfig = useGraderSyncConfig();
  const [isConnecting, setIsConnecting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isSyncingCourses, setIsSyncingCourses] = useState(false);
  const [isSyncingEvaluations, setIsSyncingEvaluations] = useState(false);

  const isSessionActive = session !== null;
  const readyVariants = getReadyGraderVariants(linkedFiles);
  const readyLabels = formatVariantsLabel(readyVariants);

  async function startGooglePermissionFlow(): Promise<void> {
    try {
      const url = await googleSession.fetchAuthUrl();
      window.location.assign(url);
    } catch {
      toast.error("No se pudo iniciar la conexión con Google.");
    }
  }

  async function handleStartGoogleLogin(): Promise<void> {
    if (isConnecting) {
      return;
    }
    setStatusMessage(null);
    setIsConnecting(true);
    try {
      await startGooglePermissionFlow();
    } finally {
      setIsConnecting(false);
    }
  }

  async function runCoursesSync(): Promise<void> {
    if (!isSessionActive || isSyncingCourses) {
      return;
    }
    setStatusMessage(null);
    setIsSyncingCourses(true);
    try {
      const summary = await syncCurrentCoursesToGrader();
      if (summary.errors.length > 0) {
        toast.error(summary.errors[0]?.message ?? "Error al sincronizar materias con Grader.");
      }
      if (summary.variantsSynced.length > 0) {
        if (summary.createdCount > 0) {
          toast.info(
            `Materias enviadas a Grader: ${summary.createdCount} nueva${summary.createdCount > 1 ? "s" : ""}.`,
          );
        } else {
          toast.info("Todas tus materias favoritas ya están sincronizadas en Grader.");
        }
      } else if (summary.errors.length === 0) {
        setStatusMessage(MISSING_GRADER_DRIVE_MESSAGE);
        toast.info(MISSING_GRADER_DRIVE_MESSAGE);
      }
    } catch (error) {
      if (error instanceof GoogleSessionExpiredError) {
        toast.info("Tu sesión de Google expiró. Vuelve a iniciar sesión.");
        await startGooglePermissionFlow();
        return;
      }
      toast.error("No se pudieron sincronizar las materias con Grader.");
    } finally {
      setIsSyncingCourses(false);
    }
  }

  async function runEvaluationsSync(): Promise<void> {
    if (!isSessionActive || isSyncingEvaluations) {
      return;
    }
    setStatusMessage(null);
    setIsSyncingEvaluations(true);
    try {
      const summary = await syncEvaluationsToGrader();
      if (summary.errors.length > 0) {
        toast.error(summary.errors[0]?.message ?? "Error al sincronizar evaluaciones con Grader.");
      }
      if (summary.variantsSynced.length > 0) {
        const parts: string[] = [];
        if (summary.createdCount > 0) {
          parts.push(`${summary.createdCount} creada${summary.createdCount > 1 ? "s" : ""}`);
        }
        if (summary.updatedCount > 0) {
          parts.push(`${summary.updatedCount} actualizada${summary.updatedCount > 1 ? "s" : ""}`);
        }
        if (parts.length > 0) {
          toast.info(`Evaluaciones sincronizadas con Grader: ${parts.join(", ")}.`);
        } else {
          toast.info("No hay cambios nuevos de evaluaciones para enviar a Grader.");
        }
      } else if (summary.errors.length === 0) {
        setStatusMessage(MISSING_GRADER_DRIVE_MESSAGE);
        toast.info(MISSING_GRADER_DRIVE_MESSAGE);
      }
      if (summary.skippedOverWeightLimit.length > 0) {
        const first = summary.skippedOverWeightLimit[0];
        toast.info(
          `${summary.skippedOverWeightLimit.length} evaluación(es) omitida(s) por superar el límite de 100% (ej. ${first?.courseName}: "${first?.title}").`,
        );
      }
    } catch (error) {
      if (error instanceof GoogleSessionExpiredError) {
        toast.info("Tu sesión de Google expiró. Vuelve a iniciar sesión.");
        await startGooglePermissionFlow();
        return;
      }
      toast.error("No se pudieron sincronizar las evaluaciones con Grader.");
    } finally {
      setIsSyncingEvaluations(false);
    }
  }

  function handleToggleCoursesSync(): void {
    const nextEnabled = !syncConfig.syncCoursesEnabled;
    updateGraderSyncConfig({ syncCoursesEnabled: nextEnabled });
    if (nextEnabled && isSessionActive) {
      void runCoursesSync();
    }
  }

  function handleToggleEvaluationsSync(): void {
    const nextEnabled = !syncConfig.syncEvaluationsEnabled;
    updateGraderSyncConfig({ syncEvaluationsEnabled: nextEnabled });
    if (nextEnabled && isSessionActive) {
      void runEvaluationsSync();
    }
  }

  const lastCoursesSyncLabel = formatSyncTime(syncConfig.lastCoursesSyncAt);
  const lastEvaluationsSyncLabel = formatSyncTime(syncConfig.lastEvaluationsSyncAt);

  return (
    <PageLayout
      title="Grader"
      isSubmodule
      backTo="/settings"
      forceBackTo
      contentWidth="narrow"
    >
      <div className="space-y-4">
        <Card className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#8B23CC] text-white shadow-xs"
              >
                <GraderLogo className="h-7 w-7" />
              </span>
              <div className="min-w-0 space-y-1">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Integración con Grader
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {isSessionActive
                    ? `Sesión de Google activa${session?.email ? ` (${session.email})` : ""}.`
                    : "Sesión de Google inactiva."}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {isSessionActive
                    ? "Solo necesitas tener tu cuenta de Google iniciada para sincronizar materias y evaluaciones con Grader."
                    : "Inicia sesión en Servicios de Google para activar la integración con Grader."}
                </p>
              </div>
            </div>

            {isSessionActive ? (
              <span className="mt-1 inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle weight="fill" aria-hidden="true" className="h-4 w-4" />
                Activa
              </span>
            ) : (
              <button
                type="button"
                disabled={isConnecting}
                onClick={() => {
                  void handleStartGoogleLogin();
                }}
                className="mt-1 shrink-0 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {isConnecting ? "Conectando..." : "Iniciar sesión con Google"}
              </button>
            )}
          </div>

          {statusMessage ? (
            <output className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200">
              <WarningCircle weight="fill" aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{statusMessage}</span>
            </output>
          ) : null}
        </Card>

        {isSessionActive ? (
          <SettingsGroup
            title="Opciones de sincronización"
            footer={
              readyVariants.length > 0
                ? `Las sincronizaciones se ejecutan automáticamente sobre: ${readyLabels}.`
                : "Las sincronizaciones se ejecutan automáticamente con tu carpeta de Grader en Google Drive."
            }
          >
            <div className="space-y-2 px-4 py-3.5">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="grader-sync-courses-switch"
                  className="min-w-0 flex-1 cursor-pointer"
                >
                  <span className="block text-sm font-semibold text-[var(--text-primary)]">
                    Sincronizar materias con Grader
                  </span>
                  {lastCoursesSyncLabel ? (
                    <span className="block text-xs text-[var(--text-secondary)]">
                      Última: {lastCoursesSyncLabel}
                    </span>
                  ) : null}
                </label>
                <button
                  id="grader-sync-courses-switch"
                  type="button"
                  role="switch"
                  aria-checked={syncConfig.syncCoursesEnabled}
                  aria-label="Sincronizar materias con Grader"
                  disabled={!isSessionActive}
                  onClick={handleToggleCoursesSync}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    syncConfig.syncCoursesEnabled
                      ? "bg-[var(--brand-primary)]"
                      : "bg-[var(--surface-border)]"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                      syncConfig.syncCoursesEnabled ? "translate-x-5" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
              <div>
                <button
                  type="button"
                  disabled={!isSessionActive || isSyncingCourses}
                  onClick={() => {
                    void runCoursesSync();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ArrowsClockwise
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 ${isSyncingCourses ? "animate-spin" : ""}`}
                  />
                  {isSyncingCourses ? "Sincronizando materias..." : "Sincronizar materias ahora"}
                </button>
              </div>
            </div>

            <div className="space-y-2 px-4 py-3.5">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="grader-sync-evaluations-switch"
                  className="min-w-0 flex-1 cursor-pointer"
                >
                  <span className="block text-sm font-semibold text-[var(--text-primary)]">
                    Sincronizar evaluaciones con Grader
                  </span>
                  {lastEvaluationsSyncLabel ? (
                    <span className="block text-xs text-[var(--text-secondary)]">
                      Última: {lastEvaluationsSyncLabel}
                    </span>
                  ) : null}
                </label>
                <button
                  id="grader-sync-evaluations-switch"
                  type="button"
                  role="switch"
                  aria-checked={syncConfig.syncEvaluationsEnabled}
                  aria-label="Sincronizar evaluaciones con Grader"
                  disabled={!isSessionActive}
                  onClick={handleToggleEvaluationsSync}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    syncConfig.syncEvaluationsEnabled
                      ? "bg-[var(--brand-primary)]"
                      : "bg-[var(--surface-border)]"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                      syncConfig.syncEvaluationsEnabled ? "translate-x-5" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
              <div>
                <button
                  type="button"
                  disabled={!isSessionActive || isSyncingEvaluations}
                  onClick={() => {
                    void runEvaluationsSync();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ArrowsClockwise
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 ${isSyncingEvaluations ? "animate-spin" : ""}`}
                  />
                  {isSyncingEvaluations
                    ? "Sincronizando evaluaciones..."
                    : "Sincronizar evaluaciones ahora"}
                </button>
              </div>
            </div>
          </SettingsGroup>
        ) : null}
      </div>
    </PageLayout>
  );
}
