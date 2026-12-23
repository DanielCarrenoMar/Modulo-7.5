import { formatBase20 } from "@modulo7/shared";
import {
  ArrowClockwise,
  CalendarCheck,
  Compass,
  DownloadSimple,
  Fire,
  Lightning,
  Medal,
  MoonStars,
  ShareNetwork,
  Sparkle,
  Timer,
  Trophy,
} from "@phosphor-icons/react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { ArchetypeId, WrappedSummary } from "../wrappedMetrics.ts";

export interface WrappedSlideDefinition {
  id: string;
  label: string;
  /** Accent hex used for the minimal single-color radial glow & highlights. */
  accentHex: string;
  /** Duration in milliseconds before auto-advancing (0 disables auto-advance). */
  durationMs: number;
  /** Whether this slide is a short narrative bridge message. */
  isInterstitial?: boolean;
}

const BURST_PARTICLES: ReadonlyArray<{ x: string; y: string; rot: string; size: number }> = [
  { x: "-95px", y: "-110px", rot: "-140deg", size: 8 },
  { x: "-48px", y: "-145px", rot: "95deg", size: 6 },
  { x: "12px", y: "-155px", rot: "-75deg", size: 9 },
  { x: "72px", y: "-125px", rot: "160deg", size: 7 },
  { x: "108px", y: "-78px", rot: "-115deg", size: 6 },
  { x: "-112px", y: "-52px", rot: "130deg", size: 7 },
  { x: "-76px", y: "64px", rot: "-90deg", size: 6 },
  { x: "86px", y: "58px", rot: "110deg", size: 8 },
];

function prefersReducedMotion(): boolean {
  if (import.meta.env.MODE === "test") {
    return true;
  }
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function AnimatedNumber({
  value,
  decimals = 0,
  suffix = "",
  durationMs = 850,
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  durationMs?: number;
}) {
  const skipAnimation = prefersReducedMotion();
  const [displayValue, setDisplayValue] = useState<number>(() => (skipAnimation ? value : 0));

  useEffect(() => {
    if (skipAnimation) {
      return;
    }
    let frameId = 0;
    const startTime = performance.now();

    function tick(now: number) {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      setDisplayValue(value * eased);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [value, durationMs, skipAnimation]);

  const formatted =
    decimals > 0 ? displayValue.toFixed(decimals) : String(Math.round(displayValue));
  return (
    <span className="tabular-nums">
      {formatted}
      {suffix}
    </span>
  );
}

function SparkleBurst({ accentHex }: { accentHex: string }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 left-1/2 z-0 -translate-x-1/2 -translate-y-1/2"
    >
      {BURST_PARTICLES.map((particle, index) => {
        const style = {
          width: `${particle.size}px`,
          height: `${particle.size}px`,
          backgroundColor: index % 2 === 0 ? accentHex : "#FFFFFF",
          "--burst-x": particle.x,
          "--burst-y": particle.y,
          "--burst-rot": particle.rot,
        } as CSSProperties;
        return (
          <span
            key={`${particle.x}-${particle.y}`}
            style={style}
            className="wrapped-burst-dot absolute rounded-sm"
          />
        );
      })}
    </div>
  );
}

export function buildWrappedSlides(summary: WrappedSummary): WrappedSlideDefinition[] {
  const topCourseColor = summary.topCourses[0]?.color ?? "#1ED760";
  const slides: WrappedSlideDefinition[] = [
    {
      id: "intro",
      label: "Portada",
      accentHex: "#1ED760",
      durationMs: 6200,
    },
    {
      id: "bridge-opening",
      label: "Tu recorrido",
      accentHex: "#38BDF8",
      durationMs: 4600,
      isInterstitial: true,
    },
    {
      id: "overview",
      label: "Tu año en números",
      accentHex: "#38BDF8",
      durationMs: 7400,
    },
  ];

  if (summary.topCourses.length > 0) {
    slides.push(
      {
        id: "bridge-courses",
        label: "Tus materias",
        accentHex: topCourseColor,
        durationMs: 4400,
        isInterstitial: true,
      },
      {
        id: "courses",
        label: "Materias protagonistas",
        accentHex: topCourseColor,
        durationMs: 7800,
      },
    );
  }

  if (summary.totalSubmissions > 0) {
    slides.push(
      {
        id: "bridge-rhythm",
        label: "Tu ritmo",
        accentHex: "#C084FC",
        durationMs: 4400,
        isInterstitial: true,
      },
      {
        id: "rhythm",
        label: "Ritmo mes a mes",
        accentHex: "#C084FC",
        durationMs: 7800,
      },
      {
        id: "habits",
        label: "Reloj y puntualidad",
        accentHex: "#60A5FA",
        durationMs: 7800,
      },
    );
  }

  if (summary.gradedCount > 0) {
    slides.push(
      {
        id: "bridge-grades",
        label: "Tus resultados",
        accentHex: "#F59E0B",
        durationMs: 4500,
        isInterstitial: true,
      },
      {
        id: "grades",
        label: "Rendimiento académico",
        accentHex: "#F59E0B",
        durationMs: 8000,
      },
    );
  }

  slides.push(
    {
      id: "bridge-archetype",
      label: "Tu esencia",
      accentHex: summary.archetype.accentFrom,
      durationMs: 4600,
      isInterstitial: true,
    },
    {
      id: "archetype",
      label: "Tu arquetipo",
      accentHex: summary.archetype.accentFrom,
      durationMs: 7800,
    },
    {
      id: "summary",
      label: "Tarjeta resumen",
      accentHex: summary.archetype.accentFrom,
      durationMs: 0,
    },
  );

  return slides;
}

function renderArchetypeIcon(id: ArchetypeId, accentHex: string): ReactNode {
  const iconClass = "h-8 w-8";
  const style = { color: accentHex };
  switch (id) {
    case "night-owl":
      return <MoonStars weight="fill" aria-hidden="true" className={iconClass} style={style} />;
    case "clutch-sprinter":
      return <Lightning weight="fill" aria-hidden="true" className={iconClass} style={style} />;
    case "master-planner":
      return <CalendarCheck weight="fill" aria-hidden="true" className={iconClass} style={style} />;
    case "honor-scholar":
      return <Trophy weight="fill" aria-hidden="true" className={iconClass} style={style} />;
    case "steady-marathoner":
      return <Fire weight="fill" aria-hidden="true" className={iconClass} style={style} />;
    case "campus-explorer":
      return <Compass weight="fill" aria-hidden="true" className={iconClass} style={style} />;
  }
}

interface WrappedSlideContentProps {
  slide: WrappedSlideDefinition;
  summary: WrappedSummary;
  isExportingPng: boolean;
  onDownloadPng: () => void;
  onShare: () => void;
  onReplay: () => void;
}

export function WrappedSlideContent({
  slide,
  summary,
  isExportingPng,
  onDownloadPng,
  onShare,
  onReplay,
}: WrappedSlideContentProps) {
  switch (slide.id) {
    case "intro":
      return <IntroSlide summary={summary} accentHex={slide.accentHex} />;
    case "bridge-opening":
      return (
        <InterstitialSlide
          eyebrow="365 días en Canvas"
          headline="Entre clases, trasnochos y entregas..."
          subline="Esto fue todo lo que construiste sin darte cuenta."
          accentHex={slide.accentHex}
        />
      );
    case "overview":
      return <OverviewSlide summary={summary} accentHex={slide.accentHex} />;
    case "bridge-courses":
      return (
        <InterstitialSlide
          eyebrow={`${summary.coursesCount} ${summary.coursesCount === 1 ? "materia" : "materias"}`}
          headline={
            summary.coursesCount > 1
              ? "Pasaste por varias aulas este año."
              : "Una materia concentró tu energía."
          }
          subline={
            summary.coursesCount > 1
              ? "Pero hubo una que se convirtió prácticamente en tu segunda casa."
              : "Mira cómo dominó tu calendario académico."
          }
          accentHex={slide.accentHex}
        />
      );
    case "courses":
      return <CoursesSlide summary={summary} accentHex={slide.accentHex} />;
    case "bridge-rhythm":
      return (
        <InterstitialSlide
          eyebrow="El pulso del año"
          headline="No todos los meses se sintieron igual."
          subline={
            summary.peakMonth
              ? "Hubo uno en especial donde el calendario no dio ni un respiro."
              : "Así se distribuyó tu ritmo semana a semana."
          }
          accentHex={slide.accentHex}
        />
      );
    case "rhythm":
      return <RhythmSlide summary={summary} accentHex={slide.accentHex} />;
    case "habits":
      return <HabitsSlide summary={summary} accentHex={slide.accentHex} />;
    case "bridge-grades":
      return (
        <InterstitialSlide
          eyebrow="Momento de verdad"
          headline={
            summary.averageBase20 !== null && summary.averageBase20 >= 17.5
              ? "Todo ese esfuerzo dejó huella."
              : summary.averageBase20 !== null && summary.averageBase20 >= 14.5
                ? "Hubo evaluaciones duras, pero supiste responder."
                : "Cada evaluación sumó experiencia."
          }
          subline="Así se ven tus resultados del último año en escala /20."
          accentHex={slide.accentHex}
        />
      );
    case "grades":
      return <GradesSlide summary={summary} accentHex={slide.accentHex} />;
    case "bridge-archetype":
      return (
        <InterstitialSlide
          eyebrow="Una última cosa"
          headline="Revisamos tus entregas, horarios y notas."
          subline="Y ya sabemos exactamente qué tipo de estudiante fuiste este año..."
          accentHex={slide.accentHex}
        />
      );
    case "archetype":
      return <ArchetypeSlide summary={summary} accentHex={slide.accentHex} />;
    case "summary":
      return (
        <SummarySlide
          summary={summary}
          accentHex={slide.accentHex}
          isExportingPng={isExportingPng}
          onDownloadPng={onDownloadPng}
          onShare={onShare}
          onReplay={onReplay}
        />
      );
    default:
      return null;
  }
}

function InterstitialSlide({
  eyebrow,
  headline,
  subline,
  accentHex,
}: {
  eyebrow: string;
  headline: string;
  subline: string;
  accentHex: string;
}) {
  return (
    <div className="flex h-full flex-col items-start justify-center px-1">
      <span
        className="wrapped-fade-up text-[11px] font-bold tracking-[0.2em] uppercase"
        style={{ color: accentHex }}
      >
        {eyebrow}
      </span>
      <h2 className="wrapped-fade-up wrapped-delay-1 mt-4 text-4xl leading-[1.08] font-bold tracking-tight text-white">
        {headline}
      </h2>
      <div
        aria-hidden="true"
        className="wrapped-bar-x wrapped-delay-2 my-6 h-0.5 w-14 rounded-full"
        style={{ backgroundColor: accentHex }}
      />
      <p className="wrapped-fade-up wrapped-delay-3 max-w-xs text-base leading-relaxed text-zinc-300">
        {subline}
      </p>
    </div>
  );
}

function IntroSlide({ summary, accentHex }: { summary: WrappedSummary; accentHex: string }) {
  return (
    <div className="flex h-full flex-col justify-between py-3">
      <div className="wrapped-fade-up flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-zinc-400 uppercase">
        <Sparkle
          weight="fill"
          aria-hidden="true"
          className="h-3.5 w-3.5"
          style={{ color: accentHex }}
        />
        <span>{summary.periodLabel}</span>
      </div>

      <div className="space-y-4">
        <p className="wrapped-fade-up wrapped-delay-1 text-base font-medium text-zinc-400">
          Hola, {summary.studentShortName}.
        </p>
        <h2 className="wrapped-spring-pop wrapped-delay-2 text-5xl leading-[1.02] font-bold tracking-tight text-white">
          Tu año en Canvas,
          <span className="mt-1 block" style={{ color: accentHex }}>
            al descubierto.
          </span>
        </h2>
        <p className="wrapped-fade-up wrapped-delay-3 max-w-[18rem] text-sm leading-relaxed text-zinc-400">
          Un resumen de tus últimos 12 meses en Módulo 7.5.
        </p>
      </div>

      <div className="wrapped-fade-up wrapped-delay-4 flex items-center justify-between border-t border-white/10 pt-4 text-xs text-zinc-400">
        <span>Toca a la derecha para avanzar</span>
        <span className="font-mono font-semibold text-white">{summary.yearLabel}</span>
      </div>
    </div>
  );
}

function OverviewSlide({ summary, accentHex }: { summary: WrappedSummary; accentHex: string }) {
  const showSubmissionsAsHero = summary.totalSubmissions > 0;
  const heroValue = showSubmissionsAsHero ? summary.totalSubmissions : summary.coursesCount;
  const heroTitle = showSubmissionsAsHero
    ? `Completaste ${summary.totalSubmissions} ${summary.totalSubmissions === 1 ? "entrega" : "entregas"}`
    : `Cursaste ${summary.coursesCount} ${summary.coursesCount === 1 ? "materia" : "materias"}`;

  return (
    <div className="flex h-full flex-col justify-between py-2">
      <div className="wrapped-fade-up space-y-1">
        <p
          className="text-[11px] font-bold tracking-[0.2em] uppercase"
          style={{ color: accentHex }}
        >
          Tu año en números
        </p>
        <h2 className="text-xl font-semibold text-zinc-300">{heroTitle}</h2>
      </div>

      <div className="my-auto space-y-3 py-4">
        <p
          className="wrapped-spring-pop wrapped-delay-1 text-8xl leading-none font-bold tracking-tighter text-white"
          style={{ textShadow: `0 0 48px ${accentHex}40` }}
        >
          <AnimatedNumber value={heroValue} />
        </p>
        <p className="wrapped-fade-up wrapped-delay-2 text-sm text-zinc-400">
          {showSubmissionsAsHero
            ? summary.totalAssignmentsInYear > 0
              ? `de ${summary.totalAssignmentsInYear} evaluaciones registradas en el último año`
              : "entregas registradas en los últimos 12 meses"
            : "materias activas durante los últimos 12 meses"}
        </p>
      </div>

      <div className="wrapped-fade-up wrapped-delay-3 grid grid-cols-3 divide-x divide-white/10 border-t border-white/10 pt-4">
        <div className="pr-3">
          <p className="text-2xl font-bold text-white">
            <AnimatedNumber value={summary.coursesCount} />
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-400">Materias</p>
        </div>
        <div className="px-3">
          <p className="text-2xl font-bold text-white">
            <AnimatedNumber value={summary.announcementsCount} />
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-400">Anuncios</p>
        </div>
        <div className="pl-3">
          <p className="text-2xl font-bold text-white">
            <AnimatedNumber value={summary.messagesExchangedCount} />
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-400">Mensajes</p>
        </div>
      </div>
    </div>
  );
}

function CoursesSlide({ summary, accentHex }: { summary: WrappedSummary; accentHex: string }) {
  const maxScore = Math.max(1, ...summary.topCourses.map((course) => course.activityScore));
  const topCourse = summary.topCourses[0];

  return (
    <div className="flex h-full flex-col justify-between gap-4 py-2">
      <div className="wrapped-fade-up space-y-2">
        <p
          className="text-[11px] font-bold tracking-[0.2em] uppercase"
          style={{ color: accentHex }}
        >
          Tu materia #1
        </p>
        {topCourse ? (
          <h2 className="wrapped-spring-pop wrapped-delay-1 line-clamp-2 text-3xl leading-[1.1] font-bold tracking-tight text-white">
            {topCourse.name}
          </h2>
        ) : null}
        {topCourse?.termName ? (
          <p className="wrapped-fade-up wrapped-delay-2 text-xs font-medium text-zinc-400">
            Periodo {topCourse.termName}
            {topCourse.averageBase20 !== null
              ? ` · Promedio ${topCourse.averageBase20.toFixed(1)}/20`
              : ""}
          </p>
        ) : null}
      </div>

      <ol className="space-y-3.5">
        {summary.topCourses.map((course, index) => {
          const barWidth =
            course.activityScore > 0
              ? Math.max(14, Math.round((course.activityScore / maxScore) * 100))
              : 14;
          return (
            <li
              key={course.id}
              style={{ animationDelay: `${160 + index * 90}ms` }}
              className="wrapped-fade-up space-y-1.5"
            >
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="font-mono text-xs font-bold text-zinc-500">0{index + 1}</span>
                  <span className="truncate text-sm font-semibold text-white">{course.name}</span>
                </div>
                <span className="shrink-0 font-mono text-xs text-zinc-400">
                  {course.submissionsCount} {course.submissionsCount === 1 ? "ent." : "ents."}
                </span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="wrapped-bar-x h-full rounded-full"
                  style={{
                    width: `${barWidth}%`,
                    backgroundColor: course.color,
                    animationDelay: `${260 + index * 90}ms`,
                  }}
                />
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function RhythmSlide({ summary, accentHex }: { summary: WrappedSummary; accentHex: string }) {
  const maxMonthCount = Math.max(1, ...summary.monthlyActivity.map((item) => item.submissions));

  return (
    <div className="flex h-full flex-col justify-between gap-4 py-2">
      <div className="wrapped-fade-up space-y-1.5">
        <p
          className="text-[11px] font-bold tracking-[0.2em] uppercase"
          style={{ color: accentHex }}
        >
          Tu mes más intenso
        </p>
        <h2 className="wrapped-spring-pop wrapped-delay-1 text-4xl leading-none font-bold tracking-tight text-white">
          {summary.peakMonth ? summary.peakMonth.label : "Tus 12 meses"}
        </h2>
        {summary.peakMonth ? (
          <p className="wrapped-fade-up wrapped-delay-2 text-sm text-zinc-400">
            <strong className="font-semibold text-white">
              <AnimatedNumber value={summary.peakMonth.submissions} />{" "}
              {summary.peakMonth.submissions === 1 ? "entrega" : "entregas"}
            </strong>{" "}
            en un solo mes.
          </p>
        ) : null}
      </div>

      {/* Minimalist 12-month bar chart */}
      <figure
        aria-label="Gráfica de entregas por mes en los últimos 12 meses"
        className="wrapped-fade-up wrapped-delay-2 py-2"
      >
        <div className="flex h-40 items-end justify-between gap-1.5 border-b border-white/10 pb-2">
          {summary.monthlyActivity.map((month, idx) => {
            const heightPct =
              month.submissions > 0
                ? Math.max(10, Math.round((month.submissions / maxMonthCount) * 100))
                : 4;
            return (
              <div key={month.key} className="flex h-full flex-1 flex-col items-center justify-end">
                {month.submissions > 0 ? (
                  <span
                    className={`mb-1 font-mono text-[10px] font-bold ${
                      month.isPeak ? "text-white" : "text-zinc-400"
                    }`}
                  >
                    {month.submissions}
                  </span>
                ) : null}
                <div
                  className="wrapped-bar-y w-full rounded-t-sm"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: month.isPeak
                      ? accentHex
                      : month.submissions > 0
                        ? "rgba(255,255,255,0.38)"
                        : "rgba(255,255,255,0.1)",
                    animationDelay: `${160 + idx * 45}ms`,
                  }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between gap-1">
          {summary.monthlyActivity.map((month) => (
            <span
              key={month.key}
              className={`flex-1 truncate text-center font-mono text-[9px] uppercase ${
                month.isPeak ? "font-bold text-white" : "text-zinc-500"
              }`}
            >
              {month.shortLabel.slice(0, 3)}
            </span>
          ))}
        </div>
      </figure>

      <div className="wrapped-fade-up wrapped-delay-4 grid grid-cols-2 divide-x divide-white/10 border-t border-white/10 pt-4">
        <div className="pr-3">
          <p className="text-[11px] tracking-wider text-zinc-500 uppercase">Día favorito</p>
          <p className="mt-1 text-xl font-bold text-white">
            {summary.favoriteWeekday?.label ?? "—"}
          </p>
        </div>
        <div className="pl-4">
          <p className="text-[11px] tracking-wider text-zinc-500 uppercase">Mejor racha</p>
          <p className="mt-1 text-xl font-bold text-white">
            <AnimatedNumber value={summary.longestActiveWeekStreak} />{" "}
            {summary.longestActiveWeekStreak === 1 ? "sem." : "sems."}
          </p>
        </div>
      </div>
    </div>
  );
}

function HabitsSlide({ summary, accentHex }: { summary: WrappedSummary; accentHex: string }) {
  const dominant = summary.dominantTimeOfDay;

  return (
    <div className="flex h-full flex-col justify-between gap-4 py-2">
      <div className="wrapped-fade-up space-y-1.5">
        <p
          className="text-[11px] font-bold tracking-[0.2em] uppercase"
          style={{ color: accentHex }}
        >
          Tu reloj académico
        </p>
        <h2 className="wrapped-spring-pop wrapped-delay-1 text-3xl leading-tight font-bold text-white">
          {dominant ? `Modo ${dominant.label.toLowerCase()}` : "Tus horarios de entrega"}
        </h2>
        {dominant ? (
          <p className="wrapped-fade-up wrapped-delay-2 text-sm text-zinc-400">
            El <strong className="text-white">{dominant.percentage}%</strong> de tus entregas
            sucedió entre {dominant.rangeLabel}.
          </p>
        ) : null}
      </div>

      <div className="space-y-3">
        {summary.timeOfDay.map((slot, idx) => {
          const isDominant = dominant?.id === slot.id;
          return (
            <div
              key={slot.id}
              style={{ animationDelay: `${160 + idx * 80}ms` }}
              className="wrapped-fade-up space-y-1"
            >
              <div className="flex items-center justify-between text-xs">
                <span className={isDominant ? "font-semibold text-white" : "text-zinc-400"}>
                  {slot.label}{" "}
                  <span className="font-mono text-[10px] text-zinc-500">{slot.rangeLabel}</span>
                </span>
                <span className="font-mono font-bold text-white">{slot.percentage}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="wrapped-bar-x h-full rounded-full"
                  style={{
                    width: `${Math.max(slot.percentage > 0 ? 6 : 0, slot.percentage)}%`,
                    backgroundColor: isDominant ? accentHex : "rgba(255,255,255,0.35)",
                    animationDelay: `${240 + idx * 80}ms`,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="wrapped-fade-up wrapped-delay-4 space-y-3 border-t border-white/10 pt-3.5">
        <div className="flex items-baseline justify-between">
          <span className="text-xs tracking-wider text-zinc-400 uppercase">Puntualidad</span>
          <span className="font-mono text-2xl font-bold text-white">
            {summary.onTimeRate !== null ? (
              <AnimatedNumber value={summary.onTimeRate} suffix="%" />
            ) : (
              "—"
            )}
          </span>
        </div>

        {summary.closestToDeadline ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5">
            <Timer
              weight="fill"
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: accentHex }}
            />
            <div className="min-w-0">
              <p className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                Entrega más al límite · {summary.closestToDeadline.formattedMargin}
              </p>
              <p className="truncate text-xs font-semibold text-white">
                {summary.closestToDeadline.assignmentName}
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function GradesSlide({ summary, accentHex }: { summary: WrappedSummary; accentHex: string }) {
  return (
    <div className="relative flex h-full flex-col justify-between gap-4 py-2">
      <SparkleBurst accentHex={accentHex} />

      <div className="wrapped-fade-up relative z-10 space-y-1">
        <p
          className="text-[11px] font-bold tracking-[0.2em] uppercase"
          style={{ color: accentHex }}
        >
          Tu rendimiento (escala /20)
        </p>
        <h2 className="text-xl font-semibold text-zinc-300">Así cerraron tus evaluaciones</h2>
      </div>

      <div className="wrapped-spring-pop wrapped-delay-1 relative z-10 my-auto py-2">
        <div className="flex items-baseline gap-2">
          <span
            className="text-7xl leading-none font-bold tracking-tighter text-white"
            style={{ textShadow: `0 0 42px ${accentHex}45` }}
          >
            {summary.averageBase20 !== null ? (
              <AnimatedNumber value={summary.averageBase20} decimals={2} />
            ) : (
              "—"
            )}
          </span>
          <span className="text-2xl font-bold text-zinc-500">/ 20</span>
        </div>
        <p className="mt-2 text-xs text-zinc-400">
          Promedio sobre {summary.gradedCount}{" "}
          {summary.gradedCount === 1 ? "evaluación calificada" : "evaluaciones calificadas"}
          {summary.highGradesCount > 0 ? ` · ${summary.highGradesCount} notas ≥ 18` : ""}
        </p>
      </div>

      {summary.bestEvaluation ? (
        <div className="wrapped-fade-up wrapped-delay-3 relative z-10 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-widest uppercase"
              style={{ color: accentHex }}
            >
              <Medal weight="fill" aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Mejor evaluación</span>
            </span>
            <span className="font-mono text-xs font-bold text-white">
              {formatBase20(summary.bestEvaluation.scoreBase20)}
            </span>
          </div>
          <p className="mt-2 line-clamp-2 text-sm font-bold text-white">
            {summary.bestEvaluation.assignmentName}
          </p>
          <p className="mt-1 truncate text-xs text-zinc-400">{summary.bestEvaluation.courseName}</p>
        </div>
      ) : null}
    </div>
  );
}

function ArchetypeSlide({ summary, accentHex }: { summary: WrappedSummary; accentHex: string }) {
  const { archetype } = summary;
  return (
    <div className="relative flex h-full flex-col justify-between py-3">
      <SparkleBurst accentHex={accentHex} />

      <p
        className="wrapped-fade-up relative z-10 text-[11px] font-bold tracking-[0.2em] uppercase"
        style={{ color: accentHex }}
      >
        Tu arquetipo del año
      </p>

      <div className="relative z-10 my-auto space-y-5">
        <div className="wrapped-spring-pop wrapped-delay-1 relative inline-flex h-16 w-16 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06]">
          <span
            aria-hidden="true"
            className="wrapped-pulse-ring pointer-events-none absolute inset-0 rounded-2xl border"
            style={{ borderColor: accentHex }}
          />
          {renderArchetypeIcon(archetype.id, accentHex)}
        </div>

        <div className="space-y-2">
          <h2 className="wrapped-spring-pop wrapped-delay-2 text-4xl leading-[1.05] font-bold tracking-tight text-white">
            {archetype.title}
          </h2>
          <p
            className="wrapped-fade-up wrapped-delay-3 text-base font-medium"
            style={{ color: accentHex }}
          >
            {archetype.tagline}
          </p>
        </div>

        <p className="wrapped-fade-up wrapped-delay-4 max-w-xs text-sm leading-relaxed text-zinc-300">
          {archetype.description}
        </p>
      </div>

      <div className="wrapped-fade-up wrapped-delay-5 relative z-10 flex flex-wrap gap-2 border-t border-white/10 pt-4">
        {archetype.traits.map((trait) => (
          <span
            key={trait}
            className="rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-zinc-200"
          >
            {trait}
          </span>
        ))}
      </div>
    </div>
  );
}

function SummarySlide({
  summary,
  accentHex,
  isExportingPng,
  onDownloadPng,
  onShare,
  onReplay,
}: {
  summary: WrappedSummary;
  accentHex: string;
  isExportingPng: boolean;
  onDownloadPng: () => void;
  onShare: () => void;
  onReplay: () => void;
}) {
  return (
    <div className="flex h-full flex-col justify-between gap-3 py-1">
      <div className="wrapped-fade-up flex items-baseline justify-between gap-2">
        <div>
          <p
            className="text-[10px] font-bold tracking-[0.2em] uppercase"
            style={{ color: accentHex }}
          >
            Módulo 7.5 · Wrapped
          </p>
          <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-white">
            El año de {summary.studentShortName}
          </h2>
        </div>
        <span className="font-mono text-xs font-semibold text-zinc-400">{summary.yearLabel}</span>
      </div>

      {/* Minimalist share card preview */}
      <div className="wrapped-spring-pop wrapped-delay-1 space-y-4 rounded-2xl border border-white/12 bg-white/[0.04] p-4">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold tracking-widest text-zinc-500 uppercase">
              Arquetipo
            </p>
            <p className="truncate text-lg font-bold text-white">{summary.archetype.title}</p>
          </div>
          <span
            aria-hidden="true"
            className="h-3 w-3 shrink-0 rounded-full"
            style={{ backgroundColor: accentHex, boxShadow: `0 0 16px ${accentHex}` }}
          />
        </div>

        <div className="grid grid-cols-3 divide-x divide-white/10 text-center">
          <div className="pr-2">
            <p className="font-mono text-2xl font-bold text-white">{summary.coursesCount}</p>
            <p className="text-[10px] text-zinc-400">Materias</p>
          </div>
          <div className="px-2">
            <p className="font-mono text-2xl font-bold text-white">{summary.totalSubmissions}</p>
            <p className="text-[10px] text-zinc-400">Entregas</p>
          </div>
          <div className="pl-2">
            <p className="font-mono text-2xl font-bold text-white">
              {summary.averageBase20 !== null ? summary.averageBase20.toFixed(1) : "—"}
            </p>
            <p className="text-[10px] text-zinc-400">Prom. /20</p>
          </div>
        </div>

        {summary.topCourses.length > 0 ? (
          <div className="space-y-2 border-t border-white/10 pt-3">
            <p className="text-[10px] font-bold tracking-widest text-zinc-500 uppercase">
              Top materias
            </p>
            {summary.topCourses.slice(0, 3).map((course, idx) => (
              <div key={course.id} className="flex items-center gap-2 text-xs">
                <span className="font-mono text-[11px] text-zinc-500">0{idx + 1}</span>
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: course.color }}
                />
                <span className="truncate font-medium text-zinc-100">{course.name}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="wrapped-fade-up wrapped-delay-2 pointer-events-auto relative z-20 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={isExportingPng}
            onClick={(event) => {
              event.stopPropagation();
              onDownloadPng();
            }}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-zinc-200 active:scale-[0.98] disabled:opacity-60"
          >
            <DownloadSimple weight="bold" aria-hidden="true" className="h-4 w-4" />
            <span>{isExportingPng ? "Generando..." : "Descargar PNG"}</span>
          </button>

          <button
            type="button"
            disabled={isExportingPng}
            onClick={(event) => {
              event.stopPropagation();
              onShare();
            }}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-white/15 active:scale-[0.98] disabled:opacity-60"
          >
            <ShareNetwork weight="bold" aria-hidden="true" className="h-4 w-4" />
            <span>Compartir</span>
          </button>
        </div>

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onReplay();
          }}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-transparent px-3 py-2 text-xs font-medium text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
        >
          <ArrowClockwise weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Ver de nuevo</span>
        </button>
      </div>
    </div>
  );
}
