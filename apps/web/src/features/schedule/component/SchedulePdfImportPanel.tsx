import { SCHEDULE_TUTORIAL_YOUTUBE_URL } from "@modulo7/shared";
import { FilePdf, UploadSimple, WarningCircle } from "@phosphor-icons/react";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Card } from "../../../component/Card.tsx";
import { YoutubeTutorialLink } from "../../../component/YoutubeTutorialLink.tsx";
import { usePat } from "../../../lib/auth/canvasSession.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { useImportSchedulePdfMutation } from "../scheduleService.ts";

export interface SchedulePdfImportPanelProps {
  /** Compact mode when used to replace an already imported schedule */
  hasExistingSchedule?: boolean;
  /** Called after a successful import with the total blocks and matched count */
  onImported?: (info: { totalBlocks: number; uniqueNrcs: number; fileName: string }) => void;
}

export function SchedulePdfImportPanel({
  hasExistingSchedule = false,
  onImported,
}: SchedulePdfImportPanelProps) {
  const token = usePat() ?? "";
  const inputRef = useRef<HTMLInputElement | null>(null);
  const importMutation = useImportSchedulePdfMutation(token);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function processFile(file: File | null | undefined) {
    if (!file) {
      return;
    }
    setErrorMessage(null);
    try {
      const result = await importMutation.mutateAsync(file);
      const meta = result.snapshot.meta;
      if (meta) {
        toast.info(
          `Horario importado: ${meta.totalBlocks} bloques (${meta.uniqueNrcs} materias).`,
        );
        onImported?.({
          totalBlocks: meta.totalBlocks,
          uniqueNrcs: meta.uniqueNrcs,
          fileName: meta.fileName,
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "No se pudo procesar el archivo PDF del horario.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    void processFile(file);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    void processFile(file);
  }

  return (
    <Card className="space-y-4">
      <YoutubeTutorialLink href={SCHEDULE_TUTORIAL_YOUTUBE_URL} />
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!isDragging) {
            setIsDragging(true);
          }
        }}
        onDragLeave={() => {
          setIsDragging(false);
        }}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-5 py-8 text-center transition ${
          isDragging
            ? "border-[var(--brand-primary)] bg-[var(--brand-secondary-soft)]"
            : "border-[var(--surface-border)] bg-[var(--surface-elevated)]/50"
        }`}
      >
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]">
          <FilePdf weight="duotone" aria-hidden="true" className="h-7 w-7" />
        </div>

        <div className="space-y-1">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {hasExistingSchedule ? "Reemplazar PDF del horario" : "Sube tu horario en PDF"}
          </h2>
          <p className="max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
            Cargar tu horario en PDF generado en{" "}
            <a
              href="https://secretariaweb.ucab.edu.ve/StudentRegistrationSsb/ssb/registrationHistory/registrationHistory"
              target="_blank"
              rel="noopener noreferrer"
              className="break-all font-medium text-[var(--brand-primary)] underline underline-offset-2 hover:opacity-80"
            >
              https://secretariaweb.ucab.edu.ve/StudentRegistrationSsb/ssb/registrationHistory/registrationHistory
            </a>
          </p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          aria-label={hasExistingSchedule ? "Reemplazar PDF del horario" : "Subir PDF del horario"}
          onChange={handleChange}
          className="sr-only"
        />

        <button
          type="button"
          disabled={importMutation.isPending}
          onClick={() => {
            inputRef.current?.click();
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <UploadSimple weight="bold" aria-hidden="true" className="h-4 w-4" />
          <span>
            {importMutation.isPending
              ? "Analizando PDF..."
              : hasExistingSchedule
                ? "Elegir nuevo PDF"
                : "Seleccionar PDF"}
          </span>
        </button>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger)]"
        >
          <WarningCircle weight="fill" aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="leading-relaxed">{errorMessage}</p>
        </div>
      ) : null}
    </Card>
  );
}
