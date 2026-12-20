import { Link } from "react-router";
import { Modulo7Logo } from "../../component/Modulo7Logo.tsx";
import { Card } from "../../component/Card.tsx";

interface LandingPageProps {
  onContinue: () => void;
}

const SELLING_POINTS = [
  "Mantén tu sesión iniciada sin interrupciones hasta 30 días.",
  "Recibe notificaciones y sincroniza con tu calendario nativo evaluaciones y tareas.",
  "Extrae con un click todas las fechas de evaluaciones contenidas en tus documentos.",
  "Descarga automáticamente todos los archivos de tu Módulo 7 para verlos sin conexión.",
  "Integración con Google Drive y NotebookLM para respaldar archivos y crear cuadernos desde tus materias.",
  "Selección múltiple de archivos para entregas de tareas en un solo paso.",
];

export function LandingPage({ onContinue }: LandingPageProps) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 bg-[var(--surface-bg)] px-5 py-10 text-[var(--text-primary)]">
      <header className="flex flex-col items-center gap-3 text-center">
        <Modulo7Logo className="h-14 w-14" />
        <h1 className="text-2xl font-bold tracking-tight">Módulo 7.5</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Un Módulo 7 mejorado y enfocado en el estudiante de la UCAB
        </p>
      </header>

      <Card className="space-y-4">
        <ul className="space-y-2.5">
          {SELLING_POINTS.map((point) => (
            <li key={point} className="flex gap-2 text-sm leading-snug">
              <span aria-hidden="true" className="text-[var(--brand-primary)]">
                ✓
              </span>
              <span>{point}</span>
            </li>
          ))}
        </ul>

        <section className="space-y-1 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3">
          <h2 className="text-sm font-semibold">La app necesita un token de acceso</h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Es una clave personal que generas en Módulo 7 y permite a la app leer tus materias,
            tareas y archivos en tu nombre, sin pedirte tu contraseña. Se guarda solo en este
            dispositivo y puedes revocarlo cuando quieras desde Módulo 7; al hacerlo, la app pierde
            el acceso.
          </p>
        </section>

        <button
          type="button"
          onClick={onContinue}
          className="flex w-full items-center justify-center rounded-xl bg-[var(--brand-primary)] px-4 py-3 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] active:scale-[0.99]"
        >
          Entendido, continuar
        </button>

        <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-[11px] text-[var(--text-secondary)]">
          <Link
            to="/privacy"
            className="underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
          >
            Política de Privacidad
          </Link>
          <span aria-hidden="true">·</span>
          <Link
            to="/terms"
            className="underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
          >
            Condiciones de Servicio
          </Link>
        </p>
      </Card>
    </main>
  );
}
