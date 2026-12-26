import {
  ArrowSquareOut,
  ArrowsClockwise,
  CheckCircle,
  GithubLogo,
  MagnifyingGlass,
  PaintBrush,
  Plus,
  ShareNetwork,
  UploadSimple,
  X,
} from "@phosphor-icons/react";
import { useState, type CSSProperties } from "react";
import { MemoryRouter } from "react-router";
import { BottomNav } from "../../../apps/web/src/app/layout/BottomNav.tsx";
import { Button } from "../../../apps/web/src/component/Button.tsx";
import { Card } from "../../../apps/web/src/component/Card.tsx";
import { EvaluationItemRow } from "../../../apps/web/src/component/EvaluationItemRow.tsx";
import { FileItemRow } from "../../../apps/web/src/component/FileItemRow.tsx";
import { GraderLogo } from "../../../apps/web/src/component/GraderLogo.tsx";
import { Modulo7Logo } from "../../../apps/web/src/component/Modulo7Logo.tsx";
import { StorageFileRow } from "../../../apps/web/src/component/StorageFileRow.tsx";
import { CourseTabCard } from "../../../apps/web/src/features/courses/component/CourseTabCard.tsx";
import { ExternalRedirectCard } from "../../../apps/web/src/features/courses/component/ExternalRedirectCard.tsx";
import { NotebookExportModal } from "../../../apps/web/src/features/courses/component/NotebookExportModal.tsx";
import { WeeklyScheduleGrid } from "../../../apps/web/src/features/schedule/component/WeeklyScheduleGrid.tsx";
import {
  SettingsGroup,
  SettingsIconBadge,
} from "../../../apps/web/src/features/settings/component/SettingsShared.tsx";
import {
  derivePaletteCssVariables,
  isPaletteDark,
  PREDEFINED_PALETTES,
} from "../../../apps/web/src/lib/ui/theme/palettes.ts";
import {
  PROMO_COURSES,
  PROMO_COURSE_COLORS,
  PROMO_CUSTOM_SCHEDULE_BLOCKS,
  PROMO_NOTEBOOK_FILES,
  PROMO_SCHEDULE_BLOCKS,
  PROMO_SCHEDULE_CUSTOMIZATION,
} from "../mockData.ts";
import { getPresetPalette, RealAppFrame } from "./RealScenePrimitives.tsx";

const NOOP = () => {};

/** Scene 09 — Authentic SchedulePage toolbar + real WeeklyScheduleGrid */
export function Scene09ScheduleBoard() {
  return (
    <RealAppFrame
      paletteId="preset-mar"
      mobileWidth={435}
      targetWidth={785}
      route="/schedule"
      className="h-[368px] rounded-[20px] border border-[var(--surface-border)] p-3 shadow-2xl"
    >
      <div className="space-y-2.5">
        {/* Authentic SchedulePage action toolbar */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-[var(--text-primary)]">Horario</span>
          <div className="flex items-center gap-1.5">
            <button
              id="btn-export"
              type="button"
              aria-label="Compartir horario como PNG"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)]"
            >
              <ShareNetwork weight="bold" className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Personalizar horario"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)]"
            >
              <PaintBrush weight="bold" className="h-3.5 w-3.5" />
            </button>
            <Button
              variant="secondary"
              className="!min-h-8 !px-2.5 !py-1 !text-[11px]"
              icon={<UploadSimple weight="bold" className="h-3.5 w-3.5" />}
            >
              Reemplazar
            </Button>
            <div id="btn-create" className="relative">
              <Button
                variant="primary"
                className="!min-h-8 !px-2.5 !py-1 !text-[11px]"
                icon={<Plus weight="bold" className="h-3.5 w-3.5" />}
              >
                Crear Bloque
              </Button>
              <div
                id="tap-create"
                className="tap-ripple tap-ripple-white"
                style={{ left: "50%", top: "50%", zIndex: 30 }}
              />
            </div>
          </div>
        </div>

        {/* Authentic WeeklyScheduleGrid with header + morning-afternoon blocks visible */}
        <div className="m75-schedule-clip h-[304px] overflow-hidden rounded-2xl">
          <WeeklyScheduleGrid
            blocks={PROMO_SCHEDULE_BLOCKS}
            customBlocks={PROMO_CUSTOM_SCHEDULE_BLOCKS}
            currentTime={{ dayOfWeek: 1, minutesFromMidnight: 10 * 60 + 25 }}
            customization={PROMO_SCHEDULE_CUSTOMIZATION}
            getCourseColor={(courseId) => PROMO_COURSE_COLORS[courseId] ?? "#3463A7"}
          />
        </div>
      </div>

      <div
        id="flash-overlay"
        className="pointer-events-none absolute inset-0 z-30 rounded-[20px] bg-white opacity-0"
      />
    </RealAppFrame>
  );
}

/** Scene 10 — Reactive real CoursesDashboard + AppearanceSettings palette pills + real BottomNav */
export interface Scene10Controller {
  setState: (paletteId: string, route: string) => void;
}

export function Scene10PalettesBoard({
  onController,
}: {
  onController: (ctrl: Scene10Controller) => void;
}) {
  const [state, setState] = useState({ paletteId: "preset-claro", route: "/" });

  onController({
    setState: (paletteId: string, route: string) => {
      setState((prev) =>
        prev.paletteId === paletteId && prev.route === route ? prev : { paletteId, route },
      );
    },
  });

  const palette = getPresetPalette(state.paletteId);
  const dark = isPaletteDark(palette);
  const cssVars = derivePaletteCssVariables(palette.tokens) as CSSProperties;
  const mobileWidth = 408;
  const scale = 640 / mobileWidth;

  return (
    <MemoryRouter key={state.route} initialEntries={[state.route]}>
      <div
        data-palette={palette.id}
        className={`m75-real-shell ${dark ? "dark" : ""} rounded-[22px] border border-[var(--surface-border)] shadow-[0_32px_76px_rgba(0,0,0,0.24)]`}
        style={{
          ...cssVars,
          width: `${mobileWidth}px`,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {/* Authentic header + live preset palette chips from AppearanceSettingsPage */}
        <header className="border-b border-[var(--surface-border)]/75 bg-[var(--surface-card)]/90 px-4 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Modulo7Logo seasonal={false} className="h-6 w-6 shrink-0 text-[var(--text-primary)]" />
              <span className="text-base font-bold text-[var(--text-primary)]">Mis materias</span>
            </div>
            <div className="flex items-center gap-1.5">
              {PREDEFINED_PALETTES.map((p) => {
                const active = p.id === palette.id;
                return (
                  <span
                    key={p.id}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      active
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                        : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full border border-black/15"
                      style={{ backgroundColor: p.tokens.brandSecondary }}
                    />
                    {active ? p.name : null}
                  </span>
                );
              })}
            </div>
          </div>
        </header>

        <div className="space-y-3 px-4 pt-3 pb-3">
          <ul className="grid grid-cols-2 gap-3">
            {PROMO_COURSES.map((course) => (
              <li key={course.id}>
                <CourseTabCard course={course} color={course.color} isFavorite />
              </li>
            ))}
          </ul>

          {/* Authentic BottomNav with active pill synced to route */}
          <div className="m75-inline-bottom-nav pt-0.5">
            <BottomNav />
          </div>
        </div>
      </div>
    </MemoryRouter>
  );
}

/** Scene 11 — Real AssignmentDetailView multi-file queue (Card + StorageFileRow + Button + ExternalRedirectCard) */
export function Scene11SubmissionsCard() {
  return (
    <RealAppFrame
      paletteId="preset-mar"
      mobileWidth={410}
      targetWidth={720}
      route="/courses/15600/assignments/42"
      className="rounded-[20px] border border-[var(--surface-border)] p-3.5 shadow-[0_24px_60px_rgba(12,59,69,0.14)]"
    >
      <Card className="space-y-3 border border-[var(--surface-border)] p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Proyecto COIL · Entrega Final
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">Intentos: 1 de 3</p>
          </div>
          <span className="rounded-full bg-[var(--brand-secondary-soft)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--brand-secondary)]">
            Subida online
          </span>
        </div>

        <ul className="space-y-2">
          {[
            {
              id: "fq-1",
              barId: "fb-1",
              statusId: "fs-1",
              name: "Informe_Proyecto_COIL.pdf",
              mime: "application/pdf",
              size: 1_420_000,
            },
            {
              id: "fq-2",
              barId: "fb-2",
              statusId: "fs-2",
              name: "Presentacion_Defensa.pptx",
              mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              size: 3_840_000,
            },
            {
              id: "fq-3",
              barId: "fb-3",
              statusId: "fs-3",
              name: "Codigo_Fuente.zip",
              mime: "application/zip",
              size: 2_150_000,
            },
          ].map((file) => (
            <li
              key={file.id}
              id={file.id}
              className="space-y-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 px-3 py-2"
            >
              <StorageFileRow
                as="div"
                name={file.name}
                mimeType={file.mime}
                sizeBytes={file.size}
                className="flex items-center justify-between gap-2.5"
                titleClassName="truncate text-xs font-semibold text-[var(--text-primary)]"
                trailing={
                  <span
                    id={file.statusId}
                    className="shrink-0 text-[11px] font-bold text-emerald-600 opacity-0"
                  >
                    Subido ✓
                  </span>
                }
              />
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-border)]/70">
                <div
                  id={file.barId}
                  className="h-full w-full rounded-full bg-[var(--brand-primary)]"
                  style={{ transformOrigin: "left center", transform: "scaleX(0)" }}
                />
              </div>
            </li>
          ))}
        </ul>

        <div className="relative pt-1">
          <Button
            id="submit-btn"
            variant="primary"
            className="w-full !py-2.5 !text-xs"
          >
            <span id="submit-label">Entregar</span>
          </Button>
          <div
            id="tap-submit"
            className="tap-ripple tap-ripple-white"
            style={{ left: "50%", top: "50%", zIndex: 30 }}
          />
        </div>
      </Card>
    </RealAppFrame>
  );
}

export function Scene11ExternalRedirect() {
  return (
    <RealAppFrame
      paletteId="preset-mar"
      mobileWidth={410}
      targetWidth={720}
      className="bg-transparent"
      style={{ backgroundColor: "transparent" }}
    >
      <ExternalRedirectCard
        title="Entregar en Módulo 7"
        description="Las entregas de tareas y exámenes supervisados se realizan directamente en la plataforma oficial de la UCAB."
        url="https://modulo7.ucab.edu.ve"
        actionLabel="Abrir entrega en Módulo 7"
      />
    </RealAppFrame>
  );
}

/** Scene 12 — Authentic SearchPage input + real FileItemRow & EvaluationItemRow results */
export function Scene12SearchBoard() {
  return (
    <RealAppFrame
      paletteId="preset-oscuro"
      mobileWidth={428}
      targetWidth={812}
      route="/search"
      className="bg-transparent"
      style={{ backgroundColor: "transparent" }}
    >
      <div className="space-y-4">
        {/* Authentic SearchPage input */}
        <div id="srch-bar" className="relative">
          <MagnifyingGlass
            weight="bold"
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--brand-secondary)]"
          />
          <div className="flex min-h-[46px] w-full items-center justify-between rounded-2xl border-2 border-[var(--brand-primary)] bg-[var(--surface-card)] py-2 pr-3 pl-10 text-base font-bold text-[var(--text-primary)] shadow-lg">
            <div className="flex items-center">
              <span id="typed-text" />
              <span id="srch-caret" className="ml-0.5 inline-block h-5 w-0.5 bg-[var(--brand-secondary)]" />
            </div>
            <div className="flex items-center gap-2">
              <span
                id="speed-pill"
                className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300 opacity-0"
              >
                0 ms · Offline
              </span>
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--text-secondary)]/25 text-[var(--text-primary)]">
                <X weight="bold" className="h-3 w-3" />
              </span>
            </div>
          </div>
        </div>

        {/* Authentic SearchPage grouped results */}
        <div className="space-y-4">
          <div className="space-y-2">
            <h2
              id="rg-1"
              className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase"
            >
              Archivos (7)
            </h2>
            <ul className="space-y-2">
              <div id="rr-1">
                <FileItemRow
                  as="div"
                  title="Plan_Clase_16570.pdf"
                  subtitle="Inteligencia Artificial: Aprendizaje Automático."
                  href="/courses/16570/files/1"
                />
              </div>
              <div id="rr-2">
                <FileItemRow
                  as="div"
                  title="202715 InvOperaciones - Plan_Evaluación.pdf"
                  subtitle="Investigación de Operaciones."
                  href="/courses/15600/files/2"
                />
              </div>
              <div id="rr-3">
                <FileItemRow
                  as="div"
                  title="PlantillaEstimación.xlsx"
                  subtitle="Desarrollo de Software."
                  href="/courses/16569/files/3"
                />
              </div>
            </ul>
          </div>

          <div className="space-y-2">
            <h2
              id="rg-2"
              className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase"
            >
              Evaluaciones (4)
            </h2>
            <ul className="space-y-2">
              <div id="rr-4">
                <EvaluationItemRow
                  title="EXAMEN LAB - Capítulo 5 - Unidad 3"
                  subtitle="Ciberseguridad Ofensiva."
                  href="/courses/17088/assignments/5"
                />
              </div>
            </ul>
          </div>
        </div>
      </div>
    </RealAppFrame>
  );
}

/** Scene 13 — Real GraderSettingsPage Card + linked JSON files + SettingsGroup sync toggles */
export function Scene13GraderLogos({ which }: { which: "m75" | "grader" }) {
  if (which === "m75") {
    return (
      <div className="inline-flex h-20 w-20 items-center justify-center text-white">
        <Modulo7Logo seasonal={false} className="h-full w-full" />
      </div>
    );
  }
  return <GraderLogo className="h-[86px] w-[86px] text-white" />;
}

export function Scene13GraderCard() {
  return (
    <RealAppFrame
      paletteId="preset-espacio"
      mobileWidth={428}
      targetWidth={800}
      route="/settings/grader"
      className="rounded-[20px] border border-[var(--surface-border)] p-3.5 shadow-2xl"
    >
      <div className="space-y-3">
        {/* Authentic GraderSettingsPage integration header + linked files Card */}
        <Card className="space-y-2.5 border border-[var(--surface-border)]/80 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#8B23CC] text-white shadow-xs">
                <GraderLogo className="h-6 w-6" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Grader UCAB
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Sesión de Google activa · vía Drive
                </p>
              </div>
            </div>
            <span
              id="gc-score"
              className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300"
            >
              <CheckCircle weight="fill" className="h-3.5 w-3.5" />
              Lista (3/3)
            </span>
          </div>

          <ul className="divide-y divide-[var(--surface-border)]/50 rounded-xl border border-[var(--surface-border)]/60 bg-[var(--surface-elevated)]/40">
            {[
              { id: "gcr-1", file: "external_changes.json", label: "Cambios externos" },
              { id: "gcr-2", file: "courses.json", label: "Materias activas" },
              { id: "gcr-3", file: "grades.json", label: "Evaluaciones y porcentajes" },
            ].map((item) => (
              <li
                key={item.id}
                id={item.id}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <code className="font-semibold text-[var(--text-primary)]">{item.file}</code>
                  <span className="ml-1.5 text-[11px] text-[var(--text-secondary)]">
                    · {item.label}
                  </span>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-300">
                  <CheckCircle weight="fill" className="h-3.5 w-3.5" />
                  Vinculado
                </span>
              </li>
            ))}
          </ul>

          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-elevated)]">
            <div
              id="gc-bar"
              className="h-full w-full rounded-full bg-[#b14aed]"
              style={{ transformOrigin: "left center", transform: "scaleX(0)" }}
            />
          </div>
        </Card>

        {/* Authentic SettingsGroup "Opciones de sincronización" */}
        <SettingsGroup title="Opciones de sincronización">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                Sincronizar materias y evaluaciones
              </span>
              <span className="block text-[11px] text-[var(--text-secondary)]">
                4 materias · 15 evaluaciones sincronizadas
              </span>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#8B23CC] px-2.5 py-1 text-[10px] font-semibold text-white">
              <ArrowsClockwise weight="bold" className="h-3 w-3" />
              Activo
            </span>
          </div>
        </SettingsGroup>
      </div>
    </RealAppFrame>
  );
}

/** Scene 14 — Act A: Real GoogleDriveSettingsPage Cards + StorageFileRow; Act B: Real NotebookExportModal */
export function Scene14DriveCard() {
  return (
    <RealAppFrame
      paletteId="preset-mar"
      mobileWidth={410}
      targetWidth={780}
      route="/settings/google-drive"
      className="rounded-[20px] border border-[var(--surface-border)] p-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.1)]"
    >
      <div className="space-y-3">
        <Card className="border border-[var(--surface-border)]/80 p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xs font-bold text-[var(--text-primary)]">Cuenta de Google</h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Sesión activa (estudiante@est.ucab.edu.ve)
              </p>
            </div>
            <span className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]">
              Conectada
            </span>
          </div>
        </Card>

        <Card className="space-y-3 border border-[var(--surface-border)]/80 p-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Duplicar documentos en Google Drive
            </span>
            <button
              id="drv-tr"
              type="button"
              role="switch"
              aria-checked="false"
              className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-[var(--surface-border)]"
            >
              <span
                id="drv-kn"
                className="inline-block h-4 w-4 translate-x-1 rounded-full bg-white shadow-xs"
              />
            </button>
          </div>

          <ul className="space-y-2">
            {[
              { id: "df-1", okId: "dok-1", name: "Guía_Unidad_1.pdf", size: 612_000 },
              { id: "df-2", okId: "dok-2", name: "Plan_de_Clase_2027.pdf", size: 428_000 },
              { id: "df-3", okId: "dok-3", name: "Ejercicios_Resueltos.pdf", size: 1_180_000 },
            ].map((item) => (
              <li
                key={item.id}
                id={item.id}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 px-3 py-2"
              >
                <StorageFileRow
                  as="div"
                  name={item.name}
                  mimeType="application/pdf"
                  sizeBytes={item.size}
                  className="flex items-center justify-between gap-2.5"
                  titleClassName="truncate text-xs font-semibold text-[var(--text-primary)]"
                  trailing={
                    <span
                      id={item.okId}
                      className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 opacity-0"
                    >
                      En Drive ✓
                    </span>
                  }
                />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </RealAppFrame>
  );
}

export interface Scene14NotebookController {
  setSelectedCount: (count: number) => void;
}

export function Scene14NotebookModal({
  onController,
}: {
  onController: (ctrl: Scene14NotebookController) => void;
}) {
  const [selectedCount, setSelectedCount] = useState(0);

  onController({
    setSelectedCount: (count: number) => {
      setSelectedCount((prev) => (prev === count ? prev : count));
    },
  });

  const selectedIds = PROMO_NOTEBOOK_FILES.slice(0, selectedCount).map((f) => f.id);

  return (
    <RealAppFrame
      paletteId="preset-oscuro"
      mobileWidth={428}
      targetWidth={615}
      className="m75-inline-dialog rounded-[20px] border border-[var(--surface-border)] shadow-2xl"
    >
      <div className="relative">
        <NotebookExportModal
          key={selectedCount}
          courseId={15600}
          courseName="Inv. de Operaciones"
          groups={[
            {
              id: "mod-1",
              moduleId: 1,
              title: "Unidad 1 · Programación Lineal",
              files: PROMO_NOTEBOOK_FILES.map((file) => ({ file, isCached: true })),
            },
          ]}
          expandedModuleIds={{ 1: true }}
          onToggleModule={NOOP}
          isSubmitting={false}
          onClose={NOOP}
          onConfirm={NOOP}
          initialSelectedFileIds={selectedIds}
        />
        <div
          id="tap-nb"
          className="tap-ripple tap-ripple-white"
          style={{ left: "82%", top: "92%", zIndex: 60 }}
        />
      </div>
    </RealAppFrame>
  );
}

/** Scene 15 — Authentic McpSettingsPage SettingsGroup cards */
export function Scene15McpBridge() {
  return (
    <RealAppFrame
      paletteId="preset-oscuro"
      mobileWidth={428}
      targetWidth={740}
      route="/settings/mcp"
      className="bg-transparent"
      style={{ backgroundColor: "transparent" }}
    >
      <SettingsGroup title="MCP Local">
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <span className="text-sm font-semibold text-[var(--text-primary)]">Activar MCP</span>
          <button
            id="mcp-tr"
            type="button"
            role="switch"
            aria-checked="false"
            className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-[var(--surface-border)]"
          >
            <span
              id="mcp-kn"
              className="inline-block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow"
            />
          </button>
        </div>

        <div className="space-y-2.5 px-4 py-3">
          <div className="space-y-1">
            <span className="block text-xs font-semibold text-[var(--text-primary)]">
              URL del bridge HTTP local
            </span>
            <div className="flex items-center justify-between rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 font-mono text-xs font-semibold text-emerald-400">
              <span>http://127.0.0.1:8765</span>
              <span
                id="mcp-dot"
                className="h-2.5 w-2.5 rounded-full bg-emerald-400 opacity-0"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]">
                Guardar URL
              </span>
              <span className="rounded-xl bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary-fg)]">
                Probar conexión
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
              <SettingsIconBadge icon={GithubLogo} colorClassName="bg-zinc-800 !h-6 !w-6 !rounded-lg" />
              <ArrowSquareOut weight="bold" className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </SettingsGroup>
    </RealAppFrame>
  );
}
