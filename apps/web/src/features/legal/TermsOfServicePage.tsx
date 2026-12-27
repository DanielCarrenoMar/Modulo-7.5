import { Link } from "react-router";
import { Card } from "../../component/Card.tsx";
import { LegalPageShell } from "./LegalPageShell.tsx";

interface TermsOfServicePageProps {
  standalone?: boolean;
}

const LAST_UPDATED = "27 de diciembre de 2026";

export function TermsOfServicePage({ standalone = false }: TermsOfServicePageProps) {
  const privacyPath = standalone ? "/privacy" : "/settings/privacy-policy";

  return (
    <LegalPageShell standalone={standalone} title="Condiciones de Servicio">
      <Card className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">Condiciones de Servicio</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Última actualización: {LAST_UPDATED} · Aplicación: <strong>Módulo 7.5</strong>
          </p>
        </div>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            1. Naturaleza del servicio
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            <strong>Módulo 7.5</strong> es una herramienta independiente desarrollada por Daniel
            Carreño y Juan Acevedo para facilitar la consulta y organización académica de
            estudiantes de la UCAB. No es un producto oficial de la UCAB ni de Instructure (Canvas)
            y no está afiliada ni respaldada por dichas instituciones.
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            2. Uso responsable y credenciales
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Al utilizar la aplicación, aceptas usarla únicamente con tu propia cuenta y token
            personal de Módulo 7, respetando las normas académicas y términos de uso de tu
            institución y de los servicios conectados (como Google Drive). Eres responsable de
            resguardar tu token personal y revocarlo en Módulo 7 si sospechas de un uso no
            autorizado.
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            3. Métricas anónimas de uso y disponibilidad
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Con el único fin de estimar la concurrencia y el uso agregado del servicio, el proxy
            puede contabilizar sesiones activas de forma anónima mediante hashes efímeros
            irreversibles (HMAC-SHA256 con clave secreta por ventana temporal), sin almacenar tu
            token ni vincularlo a tu identidad de Módulo 7. Los detalles completos se encuentran en
            la Política de Privacidad.
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            4. Disponibilidad y limitación de responsabilidad
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            La aplicación se ofrece &ldquo;tal cual&rdquo; (&ldquo;as is&rdquo;), sin garantías de
            disponibilidad continua ni de exactitud absoluta frente a cambios externos en la
            plataforma Módulo 7 o en las APIs de terceros. Te recomendamos verificar siempre tus
            fechas límite y entregas importantes directamente en Módulo 7.
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            5. Modificaciones y contacto
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Podemos actualizar estas Condiciones de Servicio cuando incorporemos nuevas funciones o
            requisitos legales. Si tienes dudas sobre el servicio o sobre el manejo de datos, puedes
            comunicarte con los desarrolladores de <strong>Módulo 7.5</strong> a través del
            repositorio oficial del proyecto.
          </p>
        </section>

        <div className="border-t border-[var(--surface-border)]/70 pt-3 text-xs text-[var(--text-secondary)]">
          Consulta también nuestra{" "}
          <Link
            to={privacyPath}
            className="font-semibold text-[var(--brand-primary)] underline-offset-2 hover:underline"
          >
            Política de Privacidad
          </Link>
          .
        </div>
      </Card>
    </LegalPageShell>
  );
}
