import { ArrowSquareOut, FileText, GithubLogo, ShieldCheck } from "@phosphor-icons/react";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import { Card } from "../../../component/Card.tsx";
import { Modulo7Logo } from "../../../component/Modulo7Logo.tsx";
import { SettingsGroup, SettingsIconBadge, SettingsNavRow } from "../component/SettingsShared.tsx";
import { FeedbackFormCard } from "./FeedbackFormCard.tsx";

const APP_VERSION = "v1.1.0";
const REPOSITORY_URL = "https://github.com/DanielCarrenoMar/Modulo-7.5";

interface DeveloperInfo {
  name: string;
  links: ReadonlyArray<{ label: string; href: string }>;
}

const DEVELOPERS: readonly DeveloperInfo[] = [
  {
    name: "Daniel Carreño",
    links: [
      {
        label: "LinkedIn",
        href: "https://www.linkedin.com/in/daniel-carre%C3%B1o-6209b1362",
      },
      {
        label: "X",
        href: "https://x.com/danielcarrenoma",
      },
      {
        label: "GitHub",
        href: "https://github.com/DanielCarrenoMar",
      },
    ],
  },
  {
    name: "Juan Acevedo",
    links: [
      {
        label: "GitHub",
        href: "https://github.com/davijuan69",
      },
    ],
  },
];

export function AboutSettingsPage() {
  return (
    <PageLayout title="Acerca de la app" isSubmodule backTo="/settings" contentWidth="narrow">
      <div className="space-y-4">
      <Card className="flex items-center gap-4">
        <Modulo7Logo className="h-12 w-12 shrink-0 text-[var(--text-primary)]" />
        <div className="min-w-0">
          <h2 className="text-base font-bold text-[var(--text-primary)]">Módulo 7.5</h2>
          <p className="text-xs font-medium text-[var(--brand-secondary)]">{APP_VERSION}</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            Cliente rápido y local-first de Módulo 7 pensado para estudiantes de la UCAB.
          </p>
        </div>
      </Card>

      <SettingsGroup title="Equipo y redes">
        {DEVELOPERS.map((dev) => (
          <div key={dev.name} className="space-y-2 px-4 py-3">
            <p className="text-sm font-semibold text-[var(--text-primary)]">{dev.name}</p>
            <div className="flex flex-wrap gap-2">
              {dev.links.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs leading-none font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary-border)] hover:text-[var(--brand-primary)]"
                >
                  <span>{link.label}</span>
                  <ArrowSquareOut
                    weight="bold"
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 -translate-y-px"
                  />
                </a>
              ))}
            </div>
          </div>
        ))}
      </SettingsGroup>

      <FeedbackFormCard appVersion={APP_VERSION} />

      <SettingsGroup title="Código fuente">
        <a
          href={REPOSITORY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3.5 px-4 py-3 transition hover:bg-[var(--surface-elevated)]/60 active:bg-[var(--surface-elevated)]"
        >
          <SettingsIconBadge icon={GithubLogo} colorClassName="bg-zinc-800" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">
              Repositorio en GitHub
            </span>
            <span className="block truncate text-xs text-[var(--text-secondary)]">
              DanielCarrenoMar/Modulo-7.5
            </span>
          </span>
          <ArrowSquareOut
            weight="bold"
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-[var(--text-secondary)]/70"
          />
        </a>
      </SettingsGroup>

      <SettingsGroup title="Legal">
        <SettingsNavRow
          to="/settings/terms"
          icon={FileText}
          iconColorClassName="bg-slate-600"
          title="Condiciones de Servicio"
        />
        <SettingsNavRow
          to="/settings/privacy-policy"
          icon={ShieldCheck}
          iconColorClassName="bg-emerald-600"
          title="Política de Privacidad"
        />
      </SettingsGroup>
    </div>
    </PageLayout>
  );
}
