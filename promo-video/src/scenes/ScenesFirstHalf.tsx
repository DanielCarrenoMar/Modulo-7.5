import {
  ArrowLeft,
  Bell,
  Books,
  CaretLeft,
  CaretRight,
  CheckSquare,
  CornersOut,
  DotsThreeVertical,
  DownloadSimple,
  GearSix,
  House,
  LockSimple,
  MagnifyingGlass,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Megaphone,
  Plus,
  Printer,
  SignOut,
  Sparkle,
  Trash,
} from "@phosphor-icons/react";
import type { CSSProperties } from "react";
import { BottomNav } from "../../../apps/web/src/app/layout/BottomNav.tsx";
import { Button } from "../../../apps/web/src/component/Button.tsx";
import { Card } from "../../../apps/web/src/component/Card.tsx";
import { FileItemRow } from "../../../apps/web/src/component/FileItemRow.tsx";
import { Modulo7Logo } from "../../../apps/web/src/component/Modulo7Logo.tsx";
import { StorageFileRow } from "../../../apps/web/src/component/StorageFileRow.tsx";
import { CollapsibleCalendar } from "../../../apps/web/src/features/calendar/component/CollapsibleCalendar.tsx";
import { CourseFilterDropdown } from "../../../apps/web/src/features/calendar/component/CourseFilterDropdown.tsx";
import { SwipeableCalendarEventCard } from "../../../apps/web/src/features/calendar/component/SwipeableCalendarEventCard.tsx";
import { CourseTabCard } from "../../../apps/web/src/features/courses/component/CourseTabCard.tsx";
import { SettingsGroup } from "../../../apps/web/src/features/settings/component/SettingsShared.tsx";
import { buildCourseHeaderGradient } from "../../../apps/web/src/lib/domain/courseVisuals.ts";
import {
  PROMO_CALENDAR_DOTS,
  PROMO_CALENDAR_EVENTS,
  PROMO_COURSES,
  PROMO_SCANNER_ITEMS,
} from "../mockData.ts";
import { RealAppFrame } from "./RealScenePrimitives.tsx";

const NOOP = () => {};

/** Scene 01 — Real StorageFileRow for the PDF chip user tries to open */
export function Scene01PdfChip() {
  return (
    <RealAppFrame
      paletteId="preset-oscuro"
      mobileWidth={340}
      targetWidth={620}
      className="rounded-3xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-2 shadow-2xl"
    >
      <div className="relative">
        <StorageFileRow
          as="div"
          name="Plan_Evaluación.pdf"
          mimeType="application/pdf"
          subtitle="Investigación de Operaciones"
          sizeBytes={428_032}
          className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--surface-card)] px-3 py-2.5"
          titleClassName="truncate text-sm font-bold text-[var(--text-primary)]"
        />
        <div id="tap-pdf" className="tap-ripple" style={{ left: "78%", top: "52%", transform: "translate(-50%,-50%) scale(0.12)" }} />
      </div>
    </RealAppFrame>
  );
}

/** Scene 02 — Real Modulo7Logo mark inside editorial brand reveal */
export function Scene02Logo({ size = 84, color = "#0a0a0a" }: { size?: number; color?: string }) {
  return (
    <div style={{ width: size, height: size, color, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
      <Modulo7Logo seasonal={false} className="h-full w-full" />
    </div>
  );
}

/** Scene 03 — Authentic CoursesDashboardPage (Header + Filter + 4 real CourseTabCards + real BottomNav) */
export function Scene03SessionBoard() {
  return (
    <RealAppFrame
      paletteId="preset-mar"
      mobileWidth={404}
      targetWidth={606}
      route="/"
      className="rounded-[24px] border border-[var(--surface-border)] shadow-[0_28px_64px_rgba(12,59,69,0.16)]"
    >
      {/* Real PageLayout mobile header */}
      <header className="border-b border-[var(--surface-border)]/75 bg-[var(--surface-card)]/90 px-4 py-3 backdrop-blur-xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Modulo7Logo seasonal={false} className="h-7 w-7 shrink-0 text-[var(--text-primary)]" />
            <h1 className="truncate text-lg font-bold leading-tight tracking-tight text-[var(--text-primary)]">
              Mis materias
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-1 text-[var(--text-primary)]">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full">
              <MagnifyingGlass weight="bold" className="h-4 w-4" />
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full">
              <Bell weight="bold" className="h-4 w-4" />
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full">
              <GearSix weight="bold" className="h-4 w-4" />
            </span>
          </div>
        </div>
      </header>

      {/* Real CoursesDashboardPage filter pills + 2x2 CourseTabCard grid */}
      <div className="space-y-3 px-4 pt-3 pb-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center rounded-full border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3 py-1 text-xs font-semibold text-[var(--brand-secondary)]">
            Favoritos
          </span>
          <span className="inline-flex items-center justify-center rounded-full border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1 text-xs font-semibold text-[var(--text-secondary)]">
            Todos
          </span>
        </div>

        <ul className="grid grid-cols-2 gap-3">
          {PROMO_COURSES.map((course, index) => (
            <li key={course.id} id={`c${index + 1}`} className="relative">
              <CourseTabCard course={course} color={course.color} isFavorite />
              {index === 0 ? (
                <div
                  id="tap-c1"
                  className="tap-ripple tap-ripple-white"
                  style={{ left: "58%", top: "55%", zIndex: 30 }}
                />
              ) : null}
            </li>
          ))}
        </ul>

        {/* Real floating pill BottomNav */}
        <div id="board-nav" className="m75-inline-bottom-nav pt-1">
          <BottomNav />
        </div>
      </div>
    </RealAppFrame>
  );
}

/** Scene 05 — Authentic Offline Mode (Dark palette PageLayout offline subtitle + 2 CourseTabCards + 2 FileItemRows) */
export function Scene05OfflineBoard() {
  return (
    <RealAppFrame
      paletteId="preset-oscuro"
      mobileWidth={400}
      targetWidth={760}
      route="/"
      className="h-[346px] rounded-[21px] border border-[var(--surface-border)]"
    >
      {/* Real PageLayout header with authentic !isOnline status bar */}
      <header className="border-b border-[var(--surface-border)]/75 bg-[var(--surface-card)]/90 px-4 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Modulo7Logo seasonal={false} className="h-7 w-7 shrink-0 text-[var(--text-primary)]" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h1 className="truncate text-base font-bold leading-tight text-[var(--text-primary)]">
                Mis materias
              </h1>
              <div className="flex min-w-0 items-center gap-1.5 text-[11px] leading-tight text-[var(--text-secondary)]">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--danger)]" />
                <span className="shrink-0 font-medium">Sin conexión</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">12:39 p. m.</span>
              </div>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-300">
            Caché offline listo
          </span>
        </div>
      </header>

      <div className="space-y-3 px-4 py-3">
        <ul className="grid grid-cols-2 gap-3">
          <li id="oc-1">
            <CourseTabCard course={PROMO_COURSES[0]!} color={PROMO_COURSES[0]!.color} isFavorite />
          </li>
          <li id="oc-2">
            <CourseTabCard course={PROMO_COURSES[1]!} color={PROMO_COURSES[1]!.color} isFavorite />
          </li>
        </ul>

        <ul className="space-y-2">
          <div id="of-1">
            <FileItemRow
              as="div"
              title="Plan_de_Evaluación.pdf"
              subtitle="En Investigación de Operaciones."
              style={{ "--course-color": "#0284c7" } as CSSProperties}
              dataCourseColor="#0284c7"
              className="recent-file-row flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)]/75 bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
              trailing={
                <span
                  id="sv-1"
                  className="shrink-0 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300"
                >
                  Guardado ✓
                </span>
              }
            />
          </div>
          <div id="of-2">
            <FileItemRow
              as="div"
              title="Guía_Unidad_3.pdf"
              subtitle="En Ciberseguridad Ofensiva."
              style={{ "--course-color": "#8b2d8b" } as CSSProperties}
              dataCourseColor="#8b2d8b"
              className="recent-file-row flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)]/75 bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
              trailing={
                <span
                  id="sv-2"
                  className="shrink-0 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300"
                >
                  Guardado ✓
                </span>
              }
            />
          </div>
        </ul>
      </div>
    </RealAppFrame>
  );
}

/** Scene 06 — Real CourseDetailPage skewed folder tabs + real FileViewerPage course header & toolbar */
export function Scene06CourseTabs() {
  return (
    <RealAppFrame
      paletteId="preset-mar"
      mobileWidth={410}
      targetWidth={780}
      className="bg-transparent"
      style={{ backgroundColor: "transparent" }}
    >
      <div
        className="course-folder-shell rounded-2xl overflow-hidden shadow-md"
        style={{ "--course-color": "#0284c7" } as CSSProperties}
      >
        <div
          style={{ background: buildCourseHeaderGradient("#0284c7") }}
          className="px-3 pt-2.5 pb-0"
        >
          <div className="course-folder-tablist flex items-end gap-0 overflow-hidden">
            <div id="cp-1" className="course-folder-tab" aria-selected="true">
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <Books weight="bold" className="h-3.5 w-3.5" />
                <span>Módulos</span>
              </span>
            </div>
            <div id="cp-2" className="course-folder-tab" aria-selected="false">
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <House weight="bold" className="h-3.5 w-3.5" />
                <span>Guías</span>
              </span>
            </div>
            <div id="cp-3" className="course-folder-tab" aria-selected="false">
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <Megaphone weight="bold" className="h-3.5 w-3.5" />
                <span>Anuncios</span>
              </span>
            </div>
            <div id="cp-4" className="course-folder-tab" aria-selected="false">
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <CheckSquare weight="bold" className="h-3.5 w-3.5" />
                <span>Recientes</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </RealAppFrame>
  );
}

export function Scene06PdfViewer() {
  return (
    <RealAppFrame
      paletteId="preset-mar"
      mobileWidth={400}
      targetWidth={780}
      className="h-[292px] rounded-[20px] border border-[var(--surface-border)] shadow-[0_24px_60px_rgba(12,59,69,0.18)]"
    >
      {/* Real PageLayout course-colored header */}
      <header
        style={{ background: buildCourseHeaderGradient("#0284c7") }}
        className="flex items-center justify-between gap-2 px-3 py-2.5 text-white"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/15">
            <ArrowLeft weight="bold" className="h-3.5 w-3.5" />
          </span>
          <h1 className="truncate text-sm font-bold leading-tight">
            202715 InvOperaciones - Plan...
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full">
            <MagnifyingGlass weight="bold" className="h-4 w-4" />
          </span>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full">
            <DotsThreeVertical weight="bold" className="h-4 w-4" />
          </span>
        </div>
      </header>

      {/* Real FileViewerPage prev/next + Abrir/Compartir row */}
      <div className="flex items-center justify-between gap-2 bg-[var(--surface-bg)] px-3 py-2">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)]">
          <CaretLeft size={14} weight="bold" />
        </span>
        <span className="inline-flex items-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1 text-[11px] font-semibold text-[var(--text-primary)]">
          Abrir / Compartir
        </span>
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)]">
          <CaretRight size={14} weight="bold" />
        </span>
      </div>

      {/* Real DocumentFileViewer rdv-pdf-controls toolbar + live PDF sheet */}
      <div className="mx-3 overflow-hidden rounded-t-xl border border-b-0 border-[var(--surface-border)] bg-[var(--surface-card)]">
        <div className="flex items-center justify-between border-b border-[var(--surface-border)]/70 px-3 py-1.5 text-[var(--text-primary)]">
          <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
            <DownloadSimple size={15} weight="bold" />
            <Printer size={15} weight="bold" />
          </div>
          <div id="zoom-pill" className="flex items-center gap-2 text-xs font-semibold">
            <MagnifyingGlassMinus size={15} weight="bold" />
            <span id="zoom-val" className="tabular-nums">
              100%
            </span>
            <MagnifyingGlassPlus size={15} weight="bold" />
          </div>
          <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
            <MagnifyingGlass size={15} weight="bold" />
            <CornersOut size={15} weight="bold" />
            <span className="text-[10px] font-semibold">1 / 1</span>
          </div>
        </div>

        <div className="relative h-[170px] overflow-hidden bg-slate-50 px-3 pt-2.5">
          <div
            id="pdf-sheet"
            className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs"
            style={{ transformOrigin: "center top" }}
          >
            <div className="text-[8px] font-bold tracking-wider text-sky-700 uppercase">
              UCAB · Ingeniería Informática · NRC 15600
            </div>
            <div className="mt-0.5 mb-2 text-[11px] font-bold text-slate-900">
              Plan de Evaluación — Investigación de Operaciones
            </div>
            <div className="space-y-1">
              <div className="grid grid-cols-[64px_1fr_32px] items-center rounded bg-slate-50 px-2 py-1 text-[9.5px] font-semibold text-slate-700">
                <span>Jue 08 Oct</span>
                <span>Taller 1 · Formulación</span>
                <span className="text-right text-sky-700">10%</span>
              </div>
              <div
                id="sr-hl-row"
                className="relative grid grid-cols-[64px_1fr_32px] items-center overflow-hidden rounded bg-slate-50 px-2 py-1 text-[9.5px] font-semibold text-slate-900"
              >
                <div
                  id="sr-hl"
                  className="absolute inset-0 bg-yellow-200"
                  style={{ transformOrigin: "left center", transform: "scaleX(0)" }}
                />
                <span className="relative z-10">Jue 29 Oct</span>
                <span className="relative z-10">Examen 1 · Método Simplex</span>
                <span className="relative z-10 text-right">20%</span>
              </div>
              <div className="grid grid-cols-[64px_1fr_32px] items-center rounded bg-slate-50 px-2 py-1 text-[9.5px] font-semibold text-slate-700">
                <span>Jue 19 Nov</span>
                <span>Examen 2 · Transporte</span>
                <span className="text-right text-sky-700">20%</span>
              </div>
              <div className="grid grid-cols-[64px_1fr_32px] items-center rounded bg-slate-50 px-2 py-1 text-[9.5px] font-semibold text-slate-700">
                <span>Jue 10 Dic</span>
                <span>Examen 3 · Colas y Simulación</span>
                <span className="text-right text-sky-700">20%</span>
              </div>
              <div className="grid grid-cols-[64px_1fr_32px] items-center rounded bg-slate-50 px-2 py-1 text-[9.5px] font-semibold text-slate-700">
                <span>Dom 13 Dic</span>
                <span>Proyecto COIL · Entrega Final</span>
                <span className="text-right text-sky-700">15%</span>
              </div>
            </div>
          </div>
          <div id="tap-zoom" className="tap-ripple tap-ripple-teal" style={{ left: "50%", top: "4%" }} />
        </div>
      </div>
    </RealAppFrame>
  );
}

/** Scene 07 — Real StorageFileRow syllabus scanner + real CollapsibleCalendar + real SwipeableCalendarEventCards */
export function Scene07ScannerCard() {
  return (
    <RealAppFrame
      paletteId="preset-oscuro"
      mobileWidth={385}
      targetWidth={700}
      className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-3 shadow-2xl"
    >
      <div id="scan-beam" className="pointer-events-none absolute inset-x-0 top-0 z-20 h-1.5 bg-teal-400 opacity-0 shadow-[0_0_20px_#2dd4bf]" />
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 pb-0.5">
          <StorageFileRow
            as="div"
            name="Plan_de_Evaluación.pdf"
            mimeType="application/pdf"
            sizeBytes={428_032}
            className="flex min-w-0 flex-1 items-center gap-2.5"
            titleClassName="truncate text-xs font-bold text-[var(--text-primary)]"
          />
          <span className="shrink-0 rounded-full bg-teal-500/20 px-2.5 py-0.5 text-[10px] font-bold text-teal-300">
            Lectura automática
          </span>
        </div>
        {PROMO_SCANNER_ITEMS.map((item) => (
          <div
            key={item.id}
            id={item.id}
            className="flex items-center justify-between rounded-xl border border-[var(--surface-border)]/70 bg-[var(--surface-elevated)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text-primary)]"
          >
            <span className="truncate pr-2">{item.label}</span>
            <span className={`shrink-0 ${item.weightClass}`}>{item.weight}</span>
          </div>
        ))}
      </div>
    </RealAppFrame>
  );
}

export function Scene07CalendarBoard() {
  const filterOptions = PROMO_COURSES.map((c) => ({
    key: String(c.id),
    value: c.id as number,
    label: c.name,
    color: c.color,
  }));

  const week1Events = PROMO_CALENDAR_EVENTS.slice(0, 2);
  const week2Events = PROMO_CALENDAR_EVENTS.slice(2, 4);

  return (
    <RealAppFrame
      paletteId="preset-oscuro"
      mobileWidth={740}
      targetWidth={820}
      route="/calendar"
      className="rounded-[20px] border border-[var(--surface-border)] p-3.5 shadow-2xl"
    >
      <div className="space-y-3.5">
        <div className="space-y-3">
          <CollapsibleCalendar
            displayYear={2026}
            displayMonth={12}
            todayDateKey="2026-12-05"
            selectedDateKey={null}
            focusedDateKey="2026-12-10"
            isCollapsed={false}
            eventColorsByDate={PROMO_CALENDAR_DOTS}
            onSelectDate={NOOP}
            onCollapsedChange={NOOP}
            onNavigatePrevious={NOOP}
            onNavigateNext={NOOP}
            onGoToToday={NOOP}
          />

          <div className="flex items-center justify-between gap-2 border-b border-[var(--surface-border)]/70 pb-2.5">
            <div className="min-w-0 flex-1">
              <CourseFilterDropdown
                options={filterOptions}
                selectedKeys={[]}
                onToggleKey={NOOP}
                onSelectAll={NOOP}
              />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                aria-label="Crear evento"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--brand-primary)] shadow-xs"
              >
                <Plus className="h-4 w-4" weight="bold" aria-hidden="true" />
              </button>
              <Button variant="primary" icon={<Sparkle weight="fill" className="h-4 w-4" />}>
                Eventos extraídos
              </Button>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="space-y-2.5">
            <div id="wk-1" className="flex min-w-0 items-center gap-2">
              <h2 className="min-w-0 truncate text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                SEMANA DEL 7 DE DICIEMBRE
              </h2>
              <span className="shrink-0 rounded-full bg-[var(--surface-elevated)] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]">
                2 tareas pendientes
              </span>
              <div aria-hidden="true" className="h-px min-w-3 flex-1 bg-[var(--surface-border)]" />
            </div>

            <div
              className="grid gap-2.5"
              style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}
            >
              {week1Events.map((item, idx) => (
                <div key={item.event.uid} id={`ev-${idx + 1}`}>
                  <SwipeableCalendarEventCard
                    event={item.event}
                    formattedDueDate={item.formattedDueDate}
                    daysRemaining={item.daysRemaining}
                    daysRemainingLabel={item.daysRemainingLabel}
                    scheduleInfo={item.scheduleInfo}
                    onDelete={NOOP}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div id="wk-2" className="flex min-w-0 items-center gap-2">
              <h2 className="min-w-0 truncate text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                SEMANA DEL 14 DE DICIEMBRE
              </h2>
              <span className="shrink-0 rounded-full bg-[var(--surface-elevated)] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]">
                2 tareas pendientes
              </span>
              <div aria-hidden="true" className="h-px min-w-3 flex-1 bg-[var(--surface-border)]" />
            </div>

            <div
              className="grid gap-2.5"
              style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}
            >
              {week2Events.map((item, idx) => (
                <div key={item.event.uid} id={`ev-${idx + 3}`}>
                  <SwipeableCalendarEventCard
                    event={item.event}
                    formattedDueDate={item.formattedDueDate}
                    daysRemaining={item.daysRemaining}
                    daysRemainingLabel={item.daysRemainingLabel}
                    scheduleInfo={item.scheduleInfo}
                    onDelete={NOOP}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </RealAppFrame>
  );
}

/** Scene 08 — Real PrivacySettingsPage SettingsGroup + buttons + local vault lock badge */
export function Scene08PrivacyVault() {
  return (
    <RealAppFrame
      paletteId="preset-mar"
      mobileWidth={410}
      targetWidth={705}
      route="/settings/privacy"
      className="rounded-[22px] border border-[var(--surface-border)] p-3.5 shadow-[0_24px_60px_rgba(10,10,10,0.12)]"
    >
      <div className="space-y-3">
        <Card className="relative overflow-hidden border border-[var(--surface-border)]/80 p-3.5">
          <div className="flex items-center gap-3">
            <div
              id="lock-circle"
              className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] shadow-md"
            >
              <LockSimple weight="fill" className="h-7 w-7" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  Token de acceso (PAT)
                </span>
                <span
                  id="local-tag"
                  className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700"
                >
                  LOCAL
                </span>
              </div>
              <div
                id="token-chip"
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 font-mono text-xs font-bold text-[var(--text-primary)]"
              >
                m75_••••••••••••9f2a
              </div>
            </div>
          </div>

          <div
            id="aes-pill"
            className="mt-3 flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2"
          >
            <span className="text-xs font-semibold text-emerald-900">
              Nube opcional activada
            </span>
            <span
              id="aes-badge"
              className="rounded-full bg-emerald-600 px-2.5 py-0.5 font-mono text-[10px] font-bold text-white"
            >
              AES-256-GCM
            </span>
          </div>
        </Card>

        {/* Authentic PrivacySettingsPage SettingsGroup cards */}
        <SettingsGroup title="Sesión y privacidad">
          <div className="p-3">
            <button
              type="button"
              className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2 text-xs font-semibold text-[var(--danger)]"
            >
              <SignOut weight="bold" className="h-3.5 w-3.5" />
              <span>Cerrar sesión y borrar token</span>
            </button>
          </div>
        </SettingsGroup>

        <div id="wipe-pill">
          <SettingsGroup title="Cerrar sesión y eliminar datos">
            <div className="p-3">
              <button
                type="button"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--danger)] px-4 py-2 text-xs font-semibold text-white"
              >
                <Trash weight="bold" className="h-3.5 w-3.5" />
                <span>Borrar todos los datos locales y remotos</span>
              </button>
            </div>
          </SettingsGroup>
        </div>
      </div>
    </RealAppFrame>
  );
}
