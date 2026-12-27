import { Link } from "react-router";
import { driveRepository } from "../../lib/external/drive/driveRepository.ts";
import { Card } from "../../component/Card.tsx";
import { LegalPageShell } from "./LegalPageShell.tsx";

interface PrivacyPolicyPageProps {
  standalone?: boolean;
}

const LAST_UPDATED = "27 de diciembre de 2026";

export function PrivacyPolicyPage({ standalone = false }: PrivacyPolicyPageProps) {
  const termsPath = standalone ? "/terms" : "/settings/terms";

  return (
    <LegalPageShell standalone={standalone} title="Política de Privacidad">
      <Card className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">Política de Privacidad</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Última actualización: {LAST_UPDATED} · Aplicación: <strong>Módulo 7.5</strong>
          </p>
        </div>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            1. Información que procesa la aplicación
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            <strong>Módulo 7.5</strong> es una aplicación web enfocada en estudiantes de la UCAB
            para mejorar la experiencia de uso de Módulo 7 (Canvas LMS). Para funcionar, procesa
            únicamente la información necesaria para mostrar tus materias, tareas, calificaciones,
            archivos y calendario académico.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--text-secondary)]">
            <li>
              <strong>Token de acceso personal (PAT) de Módulo 7:</strong> se guarda exclusivamente
              en el almacenamiento local de tu dispositivo (<code>localStorage</code>) y nunca se
              almacena en nuestros servidores ni te pedimos tu contraseña institucional.
            </li>
            <li>
              <strong>Almacenamiento local sin conexión:</strong> los datos de cursos, archivos
              descargados, eventos personalizados, preferencias visuales y claves opcionales de IA
              se guardan localmente en tu navegador (<code>localStorage</code> e{" "}
              <code>IndexedDB</code>).
            </li>
          </ul>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            2. Integración con Google Drive y APIs de Google
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Si decides conectar tu cuenta de Google de forma opcional, la aplicación solicita
            únicamente el alcance mínimo <code>{driveRepository.scope}</code>, el cual limita el
            acceso de <strong>Módulo 7.5</strong> exclusivamente a los archivos y carpetas creados o
            abiertos por la propia aplicación dentro de la carpeta raíz{" "}
            <strong>{driveRepository.rootFolderName}</strong> en tu Google Drive.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--text-secondary)]">
            <li>
              El token de acceso temporal de Google OAuth y tu correo asociado se conservan
              localmente en tu navegador para subir o duplicar los documentos académicos que elijas.
            </li>
            <li>
              No vendemos, alquilamos ni transferimos tus datos de Google Drive a terceros, ni los
              utilizamos para publicidad, perfiles comerciales o entrenamiento de modelos de
              inteligencia artificial.
            </li>
            <li>
              El uso y la transferencia de información recibida de las APIs de Google por parte de{" "}
              <strong>Módulo 7.5</strong> cumplen estrictamente con la{" "}
              <a
                href="https://developers.google.com/terms/api-services-user-data-policy"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[var(--brand-primary)] underline"
              >
                Política de Datos de Usuario de los Servicios API de Google
              </a>
              , incluidos los requisitos de Uso Limitado (Limited Use).
            </li>
          </ul>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            3. Almacenamiento remoto opcional y notificaciones
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Solo si activas explícitamente el <strong>Almacenamiento remoto</strong> en Ajustes,
            nuestro servidor privado almacena tu identificador de usuario de Módulo 7 (
            <code>user_id</code>), marcas de última conexión y lectura de novedades, eventos
            personalizados y colores de materias si habilitas el feed <code>.ics</code>, eventos
            eliminados y tu suscripción Web Push para recordatorios. Únicamente si además activas
            las notificaciones de calificaciones o de archivos, el servidor almacena tu token
            personal cifrado con AES-256-GCM y los estados de notas/archivos de tus cursos favoritos
            (y los elimina al desactivar esas opciones o el almacenamiento remoto).
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            4. Métricas anónimas de concurrencia
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Para conocer cuántos estudiantes usan la aplicación simultáneamente y por día sin
            identificar a nadie, nuestro proxy calcula en tránsito un identificador efímero e
            irreversible (<strong>HMAC-SHA256</strong> con un secreto del servidor y una ventana de
            tiempo) a partir de solicitudes autenticadas exitosas. Este identificador no contiene tu
            token ni se vincula a tu <code>user_id</code> de Módulo 7, cambia automáticamente al
            finalizar cada ventana (<strong>15 minutos</strong> y <strong>1 día</strong> en hora de
            Venezuela) y se elimina al cierre de la ventana para conservar únicamente el número
            total agregado.
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            5. Funciones opcionales de Inteligencia Artificial
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Si configuras un proveedor de IA en Ajustes con tu propia clave de API, las solicitudes
            para extraer fechas de evaluaciones se realizan usando tu clave almacenada localmente y
            se envían al proveedor que hayas seleccionado bajo sus respectivas políticas.
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            6. Eliminación y control de tus datos
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Puedes borrar tus datos locales cerrando sesión o limpiando el almacenamiento del
            navegador, desactivar y eliminar permanentemente los registros del servidor remoto desde{" "}
            <strong>Ajustes &gt; Almacenamiento remoto</strong>, y revocar el acceso de Google Drive
            en <strong>Ajustes &gt; Google Drive</strong> o desde la configuración de seguridad de
            tu cuenta de Google.
          </p>
        </section>

        <div className="border-t border-[var(--surface-border)]/70 pt-3 text-xs text-[var(--text-secondary)]">
          Consulta también nuestras{" "}
          <Link
            to={termsPath}
            className="font-semibold text-[var(--brand-primary)] underline-offset-2 hover:underline"
          >
            Condiciones de Servicio
          </Link>
          .
        </div>
      </Card>
    </LegalPageShell>
  );
}
