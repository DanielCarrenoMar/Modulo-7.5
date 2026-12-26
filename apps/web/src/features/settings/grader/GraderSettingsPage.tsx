import { useState } from "react";
import {
  ArrowsClockwise,
  Check,
  CheckCircle,
  PencilSimple,
  Plus,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import { Card } from "../../../component/Card.tsx";
import { GraderLogo } from "../../../component/GraderLogo.tsx";
import {
  googleSession,
  GoogleSessionExpiredError,
  useGoogleSession,
} from "../../../lib/auth/googleSession.ts";
import {
  GooglePickerConfigError,
  openGoogleDriveFilePicker,
  openGoogleDriveMultiFilePicker,
} from "../../../lib/sync/googlePicker.ts";
import {
  groupPickedGraderFiles,
  matchGraderFileKind,
} from "../../../lib/sync/graderDriveClient.ts";
import {
  addGraderIntegration,
  countIntegrationFiles,
  getReadyGraderIntegrations,
  GRADER_FILE_KINDS,
  GRADER_FILE_SPECS,
  isGraderIntegrationReady,
  removeGraderIntegration,
  renameGraderIntegration,
  updateGraderSyncConfig,
  upsertGraderIntegrationFiles,
  useGraderIntegrations,
  useGraderSyncConfig,
  type GraderFileKind,
  type GraderIntegration,
  type LinkedGraderVariantFiles,
} from "../../../lib/sync/graderService.ts";
import {
  syncCurrentCoursesToGrader,
  syncEvaluationsToGrader,
} from "../../../lib/sync/graderSyncService.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { SettingsGroup } from "../component/SettingsShared.tsx";

const REQUIRED_FILES_HELP_MESSAGE =
  "Selecciona external_changes.json, courses.json y grades.json de la carpeta data de Grader.";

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

function formatIntegrationLabels(integrations: readonly GraderIntegration[]): string {
  const labels = integrations.map((item) => item.label);
  if (labels.length <= 1) {
    return labels[0] ?? "";
  }
  if (labels.length === 2) {
    return `${labels[0]} y ${labels[1]}`;
  }
  return `${labels.slice(0, -1).join(", ")} y ${labels[labels.length - 1]}`;
}

function getFileIds(files: LinkedGraderVariantFiles): string[] {
  return GRADER_FILE_KINDS.map((kind) => files[kind]?.fileId).filter(
    (id): id is string => Boolean(id),
  );
}

function findDuplicateIntegration(
  existing: readonly GraderIntegration[],
  candidateFiles: LinkedGraderVariantFiles,
): GraderIntegration | null {
  const candidateIds = getFileIds(candidateFiles);
  if (candidateIds.length === 0) {
    return null;
  }
  for (const integration of existing) {
    const existingIds = new Set(getFileIds(integration.files));
    if (candidateIds.every((id) => existingIds.has(id))) {
      return integration;
    }
  }
  return null;
}

export function GraderSettingsPage() {
  const session = useGoogleSession();
  const integrations = useGraderIntegrations();
  const syncConfig = useGraderSyncConfig();
  const [isConnecting, setIsConnecting] = useState(false);
  const [activePickerTarget, setActivePickerTarget] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isSyncingCourses, setIsSyncingCourses] = useState(false);
  const [isSyncingEvaluations, setIsSyncingEvaluations] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState("");

  const isSessionActive = session !== null;
  const readyIntegrations = getReadyGraderIntegrations(integrations);
  const canSync = isSessionActive && readyIntegrations.length > 0;
  const readyLabels = formatIntegrationLabels(readyIntegrations);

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

  async function handlePickerError(error: unknown): Promise<void> {
    if (error instanceof GoogleSessionExpiredError) {
      toast.info("Tu sesión de Google expiró. Vuelve a iniciar sesión.");
      await startGooglePermissionFlow();
      return;
    }
    if (error instanceof GooglePickerConfigError) {
      toast.error(error.message);
      return;
    }
    toast.error("No se pudo abrir Google Picker para seleccionar los archivos de Grader.");
  }

  async function handleAddIntegration(): Promise<void> {
    if (activePickerTarget !== null) {
      return;
    }
    setStatusMessage(null);
    if (!isSessionActive) {
      await handleStartGoogleLogin();
      return;
    }

    setActivePickerTarget("new");
    try {
      const accessToken = await googleSession.requireAccessToken();
      const picked = await openGoogleDriveMultiFilePicker({
        accessToken,
        title: "Selecciona external_changes.json, courses.json y grades.json de Grader",
        query: "",
        mimeTypes: "application/json",
        multiSelect: true,
      });

      if (picked.length === 0) {
        return;
      }

      const { groups } = await groupPickedGraderFiles(picked);
      if (groups.length === 0) {
        setStatusMessage(REQUIRED_FILES_HELP_MESSAGE);
        toast.info(REQUIRED_FILES_HELP_MESSAGE);
        return;
      }

      const added: GraderIntegration[] = [];
      let duplicateHit: GraderIntegration | null = null;
      const currentSnapshot = [...integrations];

      for (const group of groups) {
        const duplicate = findDuplicateIntegration(currentSnapshot, group.files);
        if (duplicate) {
          duplicateHit = duplicate;
          continue;
        }
        const created = addGraderIntegration({
          variant: group.detectedVariant,
          files: group.files,
        });
        currentSnapshot.push(created);
        added.push(created);
      }

      if (added.length === 0) {
        if (duplicateHit) {
          toast.info(`Esos archivos ya están vinculados en ${duplicateHit.label}.`);
        }
        return;
      }

      const readyAdded = added.filter(isGraderIntegrationReady);
      const incompleteAdded = added.filter((item) => !isGraderIntegrationReady(item));

      if (readyAdded.length > 0 && incompleteAdded.length === 0) {
        setStatusMessage(null);
        toast.info(
          readyAdded.length === 1
            ? `Integración lista: ${readyAdded[0]?.label} (3/3 archivos).`
            : `Se agregaron ${readyAdded.length} integraciones listas (${formatIntegrationLabels(readyAdded)}).`,
        );
      } else if (incompleteAdded.length > 0) {
        const firstIncomplete = incompleteAdded[0];
        const count = firstIncomplete ? countIntegrationFiles(firstIncomplete) : 0;
        const missing = 3 - count;
        const msg = `Integración ${firstIncomplete?.label ?? "Grader"} creada (${count}/3 archivos). Selecciona ${missing === 1 ? "el archivo faltante" : `los ${missing} archivos faltantes`} para poder sincronizar.`;
        setStatusMessage(msg);
        toast.info(msg);
      }
    } catch (error) {
      await handlePickerError(error);
    } finally {
      setActivePickerTarget(null);
    }
  }

  async function handlePickMultipleForIntegration(integration: GraderIntegration): Promise<void> {
    if (activePickerTarget !== null) {
      return;
    }
    setStatusMessage(null);
    setActivePickerTarget(integration.id);
    try {
      const accessToken = await googleSession.requireAccessToken();
      const missingKinds = GRADER_FILE_KINDS.filter((kind) => !integration.files[kind]);
      const title =
        missingKinds.length > 0
          ? `Selecciona ${missingKinds.map((kind) => GRADER_FILE_SPECS[kind].fileName).join(", ")} para ${integration.label}`
          : `Selecciona los 3 archivos JSON para ${integration.label}`;

      const picked = await openGoogleDriveMultiFilePicker({
        accessToken,
        title,
        query: "",
        mimeTypes: "application/json",
        multiSelect: true,
      });

      if (picked.length === 0) {
        return;
      }

      const { groups } = await groupPickedGraderFiles(picked);
      const firstGroup = groups[0];
      if (!firstGroup) {
        setStatusMessage(REQUIRED_FILES_HELP_MESSAGE);
        toast.info(REQUIRED_FILES_HELP_MESSAGE);
        return;
      }

      const updated = upsertGraderIntegrationFiles(integration.id, firstGroup.files, {
        variant: firstGroup.detectedVariant,
      });
      if (!updated) {
        return;
      }

      if (isGraderIntegrationReady(updated)) {
        setStatusMessage(null);
        toast.info(`${updated.label} completada (3/3 archivos). Ya puedes sincronizar.`);
      } else {
        const count = countIntegrationFiles(updated);
        const msg = `${updated.label}: ${count}/3 archivos vinculados. Selecciona los archivos faltantes para sincronizar.`;
        setStatusMessage(msg);
        toast.info(msg);
      }
    } catch (error) {
      await handlePickerError(error);
    } finally {
      setActivePickerTarget(null);
    }
  }

  async function handlePickSingleFileForIntegration(
    integration: GraderIntegration,
    expectedKind: GraderFileKind,
  ): Promise<void> {
    if (activePickerTarget !== null) {
      return;
    }
    setStatusMessage(null);
    const spec = GRADER_FILE_SPECS[expectedKind];
    setActivePickerTarget(`${integration.id}:${expectedKind}`);
    try {
      const accessToken = await googleSession.requireAccessToken();
      const picked = await openGoogleDriveFilePicker({
        accessToken,
        title: `Selecciona ${spec.fileName} para ${integration.label}`,
        query: spec.fileName,
        mimeTypes: "application/json",
      });

      if (!picked) {
        return;
      }

      const matchedKind = matchGraderFileKind(picked.name);
      if (matchedKind !== expectedKind) {
        const msg = `El archivo seleccionado ("${picked.name}") no corresponde a ${spec.fileName}.`;
        setStatusMessage(msg);
        toast.info(msg);
        return;
      }

      const updated = upsertGraderIntegrationFiles(integration.id, {
        [expectedKind]: {
          ...(integration.variant ? { variant: integration.variant } : {}),
          fileKind: expectedKind,
          fileId: picked.id,
          name: picked.name,
          mimeType: picked.mimeType || "application/json",
          linkedAt: new Date().toISOString(),
        },
      });
      if (!updated) {
        return;
      }

      if (isGraderIntegrationReady(updated)) {
        setStatusMessage(null);
        toast.info(`${updated.label} completada (3/3 archivos). Ya puedes sincronizar.`);
      } else {
        const count = countIntegrationFiles(updated);
        toast.info(`${spec.fileName} vinculado en ${updated.label} (${count}/3).`);
      }
    } catch (error) {
      await handlePickerError(error);
    } finally {
      setActivePickerTarget(null);
    }
  }

  function handleRemoveIntegration(integration: GraderIntegration): void {
    const remainingReady = readyIntegrations.filter((item) => item.id !== integration.id);
    removeGraderIntegration(integration.id);
    if (editingId === integration.id) {
      setEditingId(null);
      setEditingLabel("");
    }
    if (remainingReady.length === 0) {
      updateGraderSyncConfig({
        syncCoursesEnabled: false,
        syncEvaluationsEnabled: false,
      });
    }
    setStatusMessage(null);
    toast.info(`Se eliminó la integración ${integration.label}.`);
  }

  function handleStartRename(integration: GraderIntegration): void {
    setEditingId(integration.id);
    setEditingLabel(integration.label);
  }

  function handleSaveRename(integrationId: string): void {
    const trimmed = editingLabel.trim();
    if (trimmed.length > 0) {
      renameGraderIntegration(integrationId, trimmed);
    }
    setEditingId(null);
    setEditingLabel("");
  }

  async function runCoursesSync(): Promise<void> {
    if (!canSync || isSyncingCourses) {
      return;
    }
    setStatusMessage(null);
    setIsSyncingCourses(true);
    try {
      const summary = await syncCurrentCoursesToGrader();
      if (summary.errors.length > 0) {
        toast.error(summary.errors[0]?.message ?? "Error al sincronizar materias con Grader.");
      }
      if (summary.integrationsSynced.length > 0) {
        if (summary.createdCount > 0) {
          toast.info(
            `Materias enviadas a Grader: ${summary.createdCount} nueva${summary.createdCount > 1 ? "s" : ""}.`,
          );
        } else {
          toast.info("Todas tus materias favoritas ya están sincronizadas en Grader.");
        }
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
    if (!canSync || isSyncingEvaluations) {
      return;
    }
    setStatusMessage(null);
    setIsSyncingEvaluations(true);
    try {
      const summary = await syncEvaluationsToGrader();
      if (summary.errors.length > 0) {
        toast.error(summary.errors[0]?.message ?? "Error al sincronizar evaluaciones con Grader.");
      }
      if (summary.integrationsSynced.length > 0) {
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
    if (!canSync) {
      return;
    }
    const nextEnabled = !syncConfig.syncCoursesEnabled;
    updateGraderSyncConfig({ syncCoursesEnabled: nextEnabled });
    if (nextEnabled) {
      void runCoursesSync();
    }
  }

  function handleToggleEvaluationsSync(): void {
    if (!canSync) {
      return;
    }
    const nextEnabled = !syncConfig.syncEvaluationsEnabled;
    updateGraderSyncConfig({ syncEvaluationsEnabled: nextEnabled });
    if (nextEnabled) {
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
                    ? "Solo requiere tu cuenta de Google iniciada (no hace falta activar la duplicación en Google Drive)."
                    : "Inicia sesión con tu cuenta de Google para agregar tus integraciones de Grader. No hace falta activar la duplicación en Google Drive."}
                </p>
              </div>
            </div>

            {isSessionActive ? (
              <span className="mt-1 inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle weight="fill" aria-hidden="true" className="h-4 w-4" />
                {readyIntegrations.length > 0
                  ? `${readyIntegrations.length} lista${readyIntegrations.length > 1 ? "s" : ""}`
                  : "Cuenta activa"}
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
          <>
            <div className="space-y-2.5">
              <div className="px-1">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Integraciones de Grader
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Cada integración agrupa los 3 archivos obligatorios (
                  <code>external_changes.json</code>, <code>courses.json</code> y{" "}
                  <code>grades.json</code>). Puedes agregar otra integración (por ejemplo,{" "}
                  <code>Grader</code> y <code>Grader Debug</code>) y todas las completas se
                  sincronizan a la vez.
                </p>
              </div>

              {integrations.map((integration) => {
                const count = countIntegrationFiles(integration);
                const isReady = isGraderIntegrationReady(integration);
                const isEditing = editingId === integration.id;
                const isPickingThis = activePickerTarget === integration.id;

                return (
                  <Card key={integration.id} className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        {isEditing ? (
                          <form
                            className="flex min-w-0 flex-1 items-center gap-1.5"
                            onSubmit={(event) => {
                              event.preventDefault();
                              handleSaveRename(integration.id);
                            }}
                          >
                            <input
                              type="text"
                              value={editingLabel}
                              aria-label="Nombre de la integración"
                              onChange={(event) => {
                                setEditingLabel(event.target.value);
                              }}
                              className="min-w-0 flex-1 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-input)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)]"
                            />
                            <button
                              type="submit"
                              aria-label="Guardar nombre"
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancelar edición"
                              onClick={() => {
                                setEditingId(null);
                                setEditingLabel("");
                              }}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--surface-border)] text-[var(--text-secondary)]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <span className="truncate text-sm font-bold text-[var(--text-primary)]">
                              {integration.label}
                            </span>
                            <button
                              type="button"
                              aria-label={`Renombrar ${integration.label}`}
                              onClick={() => {
                                handleStartRename(integration);
                              }}
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                            >
                              <PencilSimple className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {isReady ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle weight="fill" aria-hidden="true" className="h-3.5 w-3.5" />
                            Lista (3/3)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                            <WarningCircle weight="fill" aria-hidden="true" className="h-3.5 w-3.5" />
                            Incompleta ({count}/3)
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label={`Eliminar integración ${integration.label}`}
                          disabled={activePickerTarget !== null}
                          onClick={() => {
                            handleRemoveIntegration(integration);
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-red-500/10 hover:text-red-600 disabled:opacity-50"
                        >
                          <Trash className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <ul className="divide-y divide-[var(--surface-border)]/50 rounded-xl border border-[var(--surface-border)]/60 bg-[var(--surface-elevated)]/40">
                      {GRADER_FILE_KINDS.map((kind) => {
                        const spec = GRADER_FILE_SPECS[kind];
                        const linked = integration.files[kind];
                        const isPickingSlot = activePickerTarget === `${integration.id}:${kind}`;
                        return (
                          <li
                            key={kind}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <code className="font-semibold text-[var(--text-primary)]">
                                {spec.fileName}
                              </code>
                              <span className="ml-1.5 text-[11px] text-[var(--text-secondary)]">
                                · {spec.label}
                              </span>
                            </div>
                            {linked ? (
                              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle weight="fill" aria-hidden="true" className="h-3.5 w-3.5" />
                                Vinculado
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={activePickerTarget !== null}
                                onClick={() => {
                                  void handlePickSingleFileForIntegration(integration, kind);
                                }}
                                className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)] disabled:opacity-50"
                              >
                                {isPickingSlot ? "Seleccionando..." : `Seleccionar ${spec.fileName}`}
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      {!isReady ? (
                        <p className="text-[11px] text-amber-800 dark:text-amber-200">
                          Selecciona los 3 archivos para habilitar la sincronización de esta integración.
                        </p>
                      ) : (
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          Se sincroniza automáticamente junto con tus demás integraciones listas.
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={activePickerTarget !== null}
                        onClick={() => {
                          void handlePickMultipleForIntegration(integration);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)] disabled:opacity-50"
                      >
                        <ArrowsClockwise
                          aria-hidden="true"
                          className={`h-3.5 w-3.5 ${isPickingThis ? "animate-spin" : ""}`}
                        />
                        {isPickingThis
                          ? "Seleccionando..."
                          : isReady
                            ? "Cambiar archivos"
                            : "Completar archivos"}
                      </button>
                    </div>
                  </Card>
                );
              })}

              <button
                type="button"
                disabled={activePickerTarget !== null}
                onClick={() => {
                  void handleAddIntegration();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--surface-border)] bg-[var(--surface-card)] px-4 py-3 text-xs font-semibold text-[var(--text-primary)] shadow-xs transition hover:border-[var(--brand-primary)]/60 hover:bg-[var(--surface-elevated)] disabled:opacity-50"
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
                {activePickerTarget === "new"
                  ? "Seleccionando archivos..."
                  : integrations.length === 0
                    ? "Agregar integración con Grader"
                    : "Agregar otra integración"}
              </button>
            </div>

            <SettingsGroup
              title="Opciones de sincronización"
              footer={
                canSync
                  ? readyIntegrations.length > 1
                    ? `Las sincronizaciones se ejecutan a la vez sobre (${readyIntegrations.length}): ${readyLabels}.`
                    : `Las sincronizaciones se ejecutan automáticamente sobre: ${readyLabels}.`
                  : "Completa los 3 archivos obligatorios en al menos una integración para habilitar la sincronización."
              }
            >
              {!canSync ? (
                <div className="flex items-start gap-2 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
                  <WarningCircle weight="fill" aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    No puedes sincronizar todavía: selecciona <code>external_changes.json</code>,{" "}
                    <code>courses.json</code> y <code>grades.json</code> en una integración para
                    activarlo.
                  </span>
                </div>
              ) : null}

              <div className="space-y-2 px-4 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="grader-sync-courses-switch"
                    className={`min-w-0 flex-1 ${canSync ? "cursor-pointer" : "cursor-default opacity-60"}`}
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
                    disabled={!canSync}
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
                    disabled={!canSync || isSyncingCourses}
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
                    className={`min-w-0 flex-1 ${canSync ? "cursor-pointer" : "cursor-default opacity-60"}`}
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
                    disabled={!canSync}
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
                    disabled={!canSync || isSyncingEvaluations}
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
          </>
        ) : null}
      </div>
    </PageLayout>
  );
}
