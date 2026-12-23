import { CloudArrowUp, CloudCheck, HardDrives, Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import { Card } from "../../../component/Card.tsx";
import { usePat } from "../../../lib/auth/canvasSession.ts";
import { useServerSyncEnabled } from "../../../lib/ui/preferences/preferencesStore.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { SchedulePdfImportPanel } from "../../schedule/component/SchedulePdfImportPanel.tsx";
import { useClearScheduleMutation, useScheduleData } from "../../schedule/scheduleService.ts";

function formatImportDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return iso;
  }
  return new Date(parsed).toLocaleString("es-VE", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function ScheduleSettingsPage() {
  const token = usePat() ?? "";
  const serverSyncEnabled = useServerSyncEnabled();
  const scheduleQuery = useScheduleData();
  const clearMutation = useClearScheduleMutation(token);
  const [confirmClear, setConfirmClear] = useState(false);

  const meta = scheduleQuery.data?.meta ?? null;
  const pendingSync = Boolean(scheduleQuery.data?.pendingSync);

  async function handleConfirmClear() {
    try {
      await clearMutation.mutateAsync();
      setConfirmClear(false);
      toast.info("Horario eliminado.");
    } catch {
      toast.error("No se pudo eliminar el horario.");
    }
  }

  return (
    <PageLayout title="Horario" isSubmodule backTo="/settings" contentWidth="narrow">
      <div className="space-y-4">
        {meta ? (
          <Card className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h2 className="truncate text-sm font-bold text-[var(--text-primary)]">
                  {meta.fileName}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Importado el {formatImportDate(meta.importedAt)}
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--brand-secondary-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--brand-secondary)]">
                {serverSyncEnabled ? (
                  pendingSync ? (
                    <>
                      <CloudArrowUp weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>Pendiente</span>
                    </>
                  ) : (
                    <>
                      <CloudCheck weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>Sincronizado</span>
                    </>
                  )
                ) : (
                  <>
                    <HardDrives weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>Solo local</span>
                  </>
                )}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 border-t border-[var(--surface-border)]/70 pt-3 text-center">
              <div>
                <p className="text-base font-bold text-[var(--text-primary)]">{meta.totalBlocks}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">Bloques</p>
              </div>
              <div>
                <p className="text-base font-bold text-[var(--text-primary)]">{meta.uniqueNrcs}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">NRCs</p>
              </div>
              <div>
                <p className="text-base font-bold text-[var(--text-primary)]">
                  {typeof meta.totalCredits === "number" ? meta.totalCredits : meta.pageCount}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {typeof meta.totalCredits === "number" ? "Créditos" : "Páginas"}
                </p>
              </div>
            </div>

            <div className="flex justify-end border-t border-[var(--surface-border)]/70 pt-3">
              {confirmClear ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={clearMutation.isPending}
                    onClick={() => {
                      setConfirmClear(false);
                    }}
                    className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={clearMutation.isPending}
                    onClick={() => {
                      void handleConfirmClear();
                    }}
                    className="rounded-xl bg-[var(--danger)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                  >
                    {clearMutation.isPending ? "Eliminando..." : "Confirmar eliminación"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClear(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--danger)] transition hover:opacity-90"
                >
                  <Trash weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Eliminar horario</span>
                </button>
              )}
            </div>
          </Card>
        ) : null}

        <SchedulePdfImportPanel hasExistingSchedule={Boolean(meta)} />
      </div>
    </PageLayout>
  );
}
