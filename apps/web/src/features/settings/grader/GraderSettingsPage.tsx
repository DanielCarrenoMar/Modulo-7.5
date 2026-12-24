import { useState } from "react";
import { FolderOpen, LinkBreak, WarningCircle } from "@phosphor-icons/react";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import { Card } from "../../../component/Card.tsx";
import { googleSession, useGoogleSession } from "../../../lib/auth/googleSession.ts";
import {
  buildGraderPickerConfig,
  clearLinkedGraderFile,
  GRADER_TARGETS,
  setLinkedGraderFile,
  useGraderLinkedFiles,
  type GraderVariant,
} from "../../../lib/sync/graderService.ts";
import {
  GooglePickerConfigError,
  openGoogleDriveFilePicker,
} from "../../../lib/sync/googlePicker.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { SettingsGroup } from "../component/SettingsShared.tsx";

const GRADER_VARIANTS: readonly GraderVariant[] = ["prod", "debug"];

export function GraderSettingsPage() {
  const session = useGoogleSession();
  const linkedFiles = useGraderLinkedFiles();
  const [isStartingAuth, setIsStartingAuth] = useState(false);
  const [openingVariant, setOpeningVariant] = useState<GraderVariant | null>(null);

  const isSessionActive = session !== null;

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

  async function handlePickFile(variant: GraderVariant): Promise<void> {
    if (!isSessionActive) {
      void handleStartLogin();
      return;
    }

    setOpeningVariant(variant);
    try {
      const accessToken = await googleSession.requireAccessToken();
      const pickerConfig = buildGraderPickerConfig(variant);
      const picked = await openGoogleDriveFilePicker({
        accessToken,
        title: pickerConfig.title,
        query: pickerConfig.query,
        mimeTypes: pickerConfig.mimeTypes,
      });

      if (!picked) {
        return;
      }

      if (picked.name !== pickerConfig.expectedFileName) {
        toast.info(
          `Se vinculó "${picked.name}". El archivo esperado en ${pickerConfig.folderPath} es "${pickerConfig.expectedFileName}".`,
        );
      } else {
        toast.info(`Archivo ${picked.name} vinculado para ${GRADER_TARGETS[variant].label}.`);
      }

      setLinkedGraderFile({
        variant,
        fileId: picked.id,
        name: picked.name,
        mimeType: picked.mimeType,
        folderPath: pickerConfig.folderPath,
        linkedAt: new Date().toISOString(),
      });
    } catch (error) {
      if (error instanceof GooglePickerConfigError) {
        toast.error(error.message);
      } else {
        toast.error("No se pudo abrir Google Picker para seleccionar el archivo.");
      }
    } finally {
      setOpeningVariant(null);
    }
  }

  function handleUnlink(variant: GraderVariant): void {
    clearLinkedGraderFile(variant);
    toast.info(`Se desvinculó el archivo de ${GRADER_TARGETS[variant].label}.`);
  }

  return (
    <PageLayout title="Grader" isSubmodule backTo="/settings" contentWidth="narrow">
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
                Con Google Drive (<code>drive.file</code>), selecciona cada archivo{" "}
                <code>external_changes.json</code> una sola vez mediante el selector prefiltrado
                para autorizar su lectura y modificación.
              </p>
            </div>

            {!isSessionActive ? (
              <button
                type="button"
                disabled={isStartingAuth}
                onClick={() => {
                  void handleStartLogin();
                }}
                className="shrink-0 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                Iniciar sesión con Google
              </button>
            ) : null}
          </div>
        </Card>

        <SettingsGroup
          title="Archivos external_changes.json"
          footer="Al abrir el selector, ya estará filtrado por external_changes.json (JSON). Ubica la carpeta correspondiente en tu Drive y confirma el archivo."
        >
          {GRADER_VARIANTS.map((variant) => {
            const target = GRADER_TARGETS[variant];
            const linked = linkedFiles[variant] ?? null;
            const isOpening = openingVariant === variant;
            const hasNameMismatch = linked !== null && linked.name !== target.fileName;

            return (
              <div key={variant} className="space-y-3 px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <FolderOpen
                        weight="fill"
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                      />
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {target.label}
                      </h3>
                    </div>
                    <p className="break-all font-mono text-[11px] text-[var(--text-secondary)]">
                      {target.folderPath}/{target.fileName}
                    </p>
                    {linked ? (
                      <div className="flex items-center gap-1.5 pt-0.5 text-xs">
                        {hasNameMismatch ? (
                          <WarningCircle
                            weight="fill"
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0 text-amber-500"
                          />
                        ) : null}
                        <span
                          className={
                            hasNameMismatch
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }
                        >
                          Vinculado: {linked.name}
                        </span>
                      </div>
                    ) : (
                      <p className="pt-0.5 text-xs text-[var(--text-secondary)]">Sin vincular</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isOpening || isStartingAuth}
                    onClick={() => {
                      void handlePickFile(variant);
                    }}
                    className="rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
                  >
                    {isOpening
                      ? "Abriendo selector..."
                      : linked
                        ? `Cambiar archivo (${target.label})`
                        : `Seleccionar archivo (${target.label})`}
                  </button>

                  {linked ? (
                    <button
                      type="button"
                      onClick={() => {
                        handleUnlink(variant);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)]"
                    >
                      <LinkBreak aria-hidden="true" className="h-3.5 w-3.5" />
                      Desvincular
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </SettingsGroup>
      </div>
    </PageLayout>
  );
}
