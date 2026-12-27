import { ArrowSquareOut, CheckCircle, PaperPlaneTilt } from "@phosphor-icons/react";
import { useState, type FormEvent } from "react";
import { Button } from "../../../component/Button.tsx";
import { Card } from "../../../component/Card.tsx";
import { usePat } from "../../../lib/auth/canvasSession.ts";
import { detectDevicePlatform } from "../../../lib/platform/deviceService.ts";
import {
  submitFeedbackOnWorker,
  type FeedbackSubmissionResponse,
  type FeedbackType,
} from "../../../lib/platform/pushApi.ts";

const FEEDBACK_TYPES: ReadonlyArray<{ value: FeedbackType; label: string }> = [
  { value: "idea", label: "Idea" },
  { value: "mejora", label: "Mejora" },
  { value: "bug", label: "Error" },
];

const INPUT_CLASS =
  "mt-1 w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:border-[var(--brand-primary)] focus:outline-none";

export function FeedbackFormCard({ appVersion = "v1.0.0" }: { appVersion?: string }) {
  const token = usePat() ?? "";
  const [type, setType] = useState<FeedbackType>("idea");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [includeMetadata, setIncludeMetadata] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdIssue, setCreatedIssue] = useState<FeedbackSubmissionResponse["issue"] | null>(
    null,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();

    if (!token) {
      setError("Inicia sesión para poder enviar sugerencias.");
      return;
    }
    if (!trimmedTitle) {
      setError("Escribe un título breve para tu sugerencia.");
      return;
    }
    if (!trimmedDescription) {
      setError("Describe brevemente tu sugerencia o el error encontrado.");
      return;
    }

    setError(null);
    setCreatedIssue(null);
    setIsSubmitting(true);

    try {
      const metadata = includeMetadata
        ? {
            appVersion,
            platform: detectDevicePlatform(),
            userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
          }
        : undefined;

      const response = await submitFeedbackOnWorker(token, {
        type,
        title: trimmedTitle,
        description: trimmedDescription,
        metadata,
      });

      setCreatedIssue(response.issue);
      setTitle("");
      setDescription("");
    } catch (submitError) {
      setError(
        submitError instanceof Error && submitError.message
          ? submitError.message
          : "No se pudo enviar la sugerencia. Intenta nuevamente.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h3 className="text-sm font-bold text-[var(--text-primary)]">Enviar sugerencia o reporte</h3>
      </div>

      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-3">
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">Tipo</legend>
          <div className="grid grid-cols-3 gap-2">
            {FEEDBACK_TYPES.map((option) => {
              const isSelected = type === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setType(option.value);
                  }}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    isSelected
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                      : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="block text-xs font-medium text-[var(--text-secondary)]">
          Título
          <input
            type="text"
            maxLength={120}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            className={INPUT_CLASS}
          />
        </label>

        <label className="block text-xs font-medium text-[var(--text-secondary)]">
          Descripción
          <textarea
            rows={4}
            maxLength={4000}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
            placeholder="Cuéntanos qué te gustaría mejorar o qué ocurrió..."
            className={INPUT_CLASS}
          />
        </label>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={includeMetadata}
            onChange={(event) => {
              setIncludeMetadata(event.target.checked);
            }}
            className="h-4 w-4 rounded border-[var(--surface-border)] accent-[var(--brand-primary)]"
          />
          <span>Adjuntar datos técnicos básicos (versión y plataforma)</span>
        </label>

        {error ? (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}

        {createdIssue ? (
          <output
            className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-800 dark:text-emerald-200"
          >
            <CheckCircle weight="fill" aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 space-y-1">
              <p className="font-semibold">¡Gracias! Se creó el issue #{createdIssue.number}.</p>
              <a
                href={createdIssue.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 leading-none font-medium underline"
              >
                <span>Ver en GitHub</span>
                <ArrowSquareOut
                  weight="bold"
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 -translate-y-px"
                />
              </a>
            </div>
          </output>
        ) : null}

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            disabled={isSubmitting}
            icon={<PaperPlaneTilt weight="bold" className="h-4 w-4" />}
          >
            {isSubmitting ? "Enviando..." : "Enviar sugerencia"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
