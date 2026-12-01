import { useState, type ClipboardEvent } from "react";

interface PatFieldProps {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (value: string) => void;
  /** Called immediately with the pasted token (desktop paste or mobile "Pegar" button). */
  onPasteToken: (token: string) => void;
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="3" />
      {!open ? <path d="M3 3l18 18" strokeLinecap="round" /> : null}
    </svg>
  );
}

/** Token input with show/hide toggle and an in-field "Pegar" button (mobile only). */
export function PatField({
  id,
  label,
  value,
  disabled,
  invalid,
  onChange,
  onPasteToken,
}: PatFieldProps) {
  const [visible, setVisible] = useState(false);
  const [clipboardBlocked, setClipboardBlocked] = useState(false);

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text").trim();
    if (!text) {
      return;
    }
    event.preventDefault();
    onChange(text);
    onPasteToken(text);
  }

  async function handlePasteButton() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        return;
      }
      setClipboardBlocked(false);
      onChange(text);
      onPasteToken(text);
    } catch {
      setClipboardBlocked(true);
    }
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-[var(--text-primary)]">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          inputMode="text"
          value={value}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          onChange={(event) => onChange(event.target.value)}
          onPaste={handlePaste}
          className={`w-full rounded-xl border bg-[var(--surface-elevated)] py-3 pr-28 pl-3.5 font-mono text-sm text-[var(--text-primary)] outline-none transition placeholder:font-sans focus:ring-2 disabled:opacity-70 md:pr-11 ${
            invalid
              ? "border-[var(--danger)] focus:ring-[var(--danger)]/20"
              : "border-[var(--surface-border)] focus:border-[var(--brand-primary)] focus:ring-[var(--brand-primary)]/20"
          }`}
        />
        <div className="absolute inset-y-0 right-1.5 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Ocultar contenido" : "Mostrar contenido"}
            className="rounded-lg p-2 text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
          >
            <EyeIcon open={visible} />
          </button>
          <button
            type="button"
            onClick={() => void handlePasteButton()}
            disabled={disabled}
            className="rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary-fg)] transition active:scale-95 disabled:opacity-60 md:hidden"
          >
            Pegar
          </button>
        </div>
      </div>
      {clipboardBlocked ? (
        <p className="text-[11px] text-[var(--text-secondary)]">
          No pudimos leer el portapapeles. Mantén presionado el campo y elige «Pegar».
        </p>
      ) : null}
    </div>
  );
}
