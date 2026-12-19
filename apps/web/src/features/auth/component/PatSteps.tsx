import { MODULO7_SETTINGS_URL, PAT_TUTORIAL_YOUTUBE_URL } from "@modulo7/shared";
import { YoutubeLogo } from "@phosphor-icons/react";
import type { ReactNode } from "react";

function ExternalIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path
        d="M11 3h6v6M17 3l-8 8M8 5H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Step({
  n,
  title,
  children,
  last,
}: {
  n: number;
  title: string;
  children?: ReactNode;
  last?: boolean;
}) {
  return (
    <li className="relative flex gap-3">
      {!last ? (
        <span
          aria-hidden="true"
          className="absolute top-8 bottom-0 left-[13px] w-px bg-[var(--surface-border)]"
        />
      ) : null}
      <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--brand-secondary-soft)] text-xs font-bold text-[var(--brand-secondary)] ring-1 ring-[var(--brand-secondary-border)]">
        {n}
      </span>
      <div className={`min-w-0 flex-1 space-y-2 ${last ? "" : "pb-5"}`}>
        <p className="pt-1 text-sm font-semibold text-[var(--text-primary)]">{title}</p>
        {children}
      </div>
    </li>
  );
}

/** Visual step-by-step guide that mirrors what the user sees in Módulo 7 (Canvas). */
export function PatSteps() {
  return (
    <div className="space-y-4">
      <a
        href={PAT_TUTORIAL_YOUTUBE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[#FF0000]/40 hover:bg-[#FF0000]/5"
      >
        <span className="flex items-center gap-2">
          <YoutubeLogo
            size={18}
            weight="fill"
            className="shrink-0 text-[#FF0000]"
            aria-hidden="true"
          />
          <span>Ver tutorial en YouTube</span>
        </span>
        <ExternalIcon />
      </a>

      <ol className="text-xs text-[var(--text-secondary)]">
        <Step n={1} title="Entra a configuración en tu perfil en Módulo 7">
          <a
            href={MODULO7_SETTINGS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-secondary)] transition hover:border-[var(--brand-secondary)]"
          >
            Abrir Modulo7: configuración de perfil
            <ExternalIcon />
          </a>
        </Step>

        <Step n={2} title="Crea un token nuevo">
          <p>
            Una vez dentro, en la sección de{" "}
            <strong className="text-[var(--text-primary)]">Integraciones aprobadas</strong>, pulsa
            un boton que se vea asi:
          </p>
          <span
            aria-hidden="true"
            className="inline-block rounded bg-[#2d7fc4] px-2.5 py-1 text-[11px] font-medium text-white shadow-xs"
          >
            + Nuevo token de acceso
          </span>
          <p>
            En vencimiento coloca el día dentro de 30 días y pulsa{" "}
            <strong className="text-[var(--text-primary)]">Generar token</strong>.
          </p>
        </Step>

        <Step n={3} title="Copia el token"></Step>

        <Step n={4} title="Pégalo aquí abajo" last />
      </ol>
    </div>
  );
}
