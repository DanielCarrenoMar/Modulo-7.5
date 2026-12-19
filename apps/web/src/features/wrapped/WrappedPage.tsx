import {
  ArrowClockwise,
  CaretLeft,
  CaretRight,
  Pause,
  Play,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { useIsOnline } from "../../lib/platform/connectivity.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { buildWrappedSlides, WrappedSlideContent } from "./component/WrappedSlides.tsx";
import { createWrappedMusicController, type WrappedMusicController } from "./wrappedAudio.ts";
import {
  buildWrappedShareText,
  createWrappedCardPngBlob,
  downloadWrappedCardPng,
} from "./wrappedCardCanvas.ts";
import { useWrappedSummary, type WrappedLoadProgress } from "./wrappedService.ts";

const INITIAL_PROGRESS: WrappedLoadProgress = {
  stageLabel: "Conectando con Canvas...",
  detailLabel: "Preparando tu resumen del último año",
  percent: 8,
};

const AMBIENT_PARTICLES: ReadonlyArray<{
  left: string;
  top: string;
  size: number;
  duration: string;
  delay: string;
}> = [
  { left: "14%", top: "76%", size: 4, duration: "6.5s", delay: "0s" },
  { left: "34%", top: "86%", size: 3, duration: "8s", delay: "1.2s" },
  { left: "58%", top: "80%", size: 5, duration: "7.2s", delay: "0.6s" },
  { left: "78%", top: "74%", size: 3, duration: "6.8s", delay: "2.1s" },
  { left: "86%", top: "88%", size: 4, duration: "7.8s", delay: "1.5s" },
  { left: "24%", top: "64%", size: 3, duration: "8.4s", delay: "2.8s" },
];

export function WrappedPage() {
  const token = usePat() ?? "";
  const isOnline = useIsOnline();
  const navigate = useNavigate();

  const [loadProgress, setLoadProgress] = useState<WrappedLoadProgress>(INITIAL_PROGRESS);
  const [slideIndex, setSlideIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isMusicActive, setIsMusicActive] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);

  const musicRef = useRef<WrappedMusicController | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressNextClickRef = useRef(false);

  const handleProgress = useCallback((progress: WrappedLoadProgress) => {
    setLoadProgress(progress);
  }, []);

  const wrappedQuery = useWrappedSummary(token, handleProgress);
  const summary = wrappedQuery.data ?? null;

  const slides = useMemo(() => (summary ? buildWrappedSlides(summary) : []), [summary]);
  const totalSlides = slides.length;
  const safeSlideIndex = totalSlides > 0 ? Math.min(slideIndex, totalSlides - 1) : 0;
  const activeSlide = slides[safeSlideIndex] ?? null;
  const isLastSlide = totalSlides > 0 && safeSlideIndex >= totalSlides - 1;
  const effectivePaused = isPaused || isHolding;

  // Initialize and dispose procedural Web Audio background music
  useEffect(() => {
    const controller = createWrappedMusicController();
    musicRef.current = controller;
    return () => {
      controller.dispose();
      musicRef.current = null;
    };
  }, []);

  // Attempt to start background music once the Wrapped summary is ready
  useEffect(() => {
    if (!summary) {
      return;
    }
    const controller = musicRef.current;
    if (!controller) {
      return;
    }
    let cancelled = false;
    void controller.start().then((started) => {
      if (!cancelled) {
        setIsMusicActive(started && !controller.isMuted());
      }
    });
    return () => {
      cancelled = true;
    };
  }, [summary]);

  // Unlock audio on first user interaction if browser autoplay suspended AudioContext
  const ensureAudioUnlocked = useCallback(() => {
    const controller = musicRef.current;
    if (!controller || controller.isMuted() || controller.isPlaying()) {
      return;
    }
    void controller.resume().then((started) => {
      if (started) {
        setIsMusicActive(!controller.isMuted());
      }
    });
  }, []);

  const toggleMute = useCallback(() => {
    const controller = musicRef.current;
    if (!controller) {
      setIsMuted((prev) => !prev);
      return;
    }
    const nextMuted = !controller.isMuted();
    controller.setMuted(nextMuted);
    setIsMuted(nextMuted);
    if (nextMuted) {
      setIsMusicActive(false);
    } else {
      void controller.resume().then((started) => {
        setIsMusicActive(started);
      });
    }
  }, []);

  const goToPrevious = useCallback(() => {
    ensureAudioUnlocked();
    setSlideIndex((current) => {
      const next = Math.max(0, current - 1);
      if (next !== current) {
        musicRef.current?.playTransitionChime();
      }
      return next;
    });
  }, [ensureAudioUnlocked]);

  const goToNext = useCallback(() => {
    ensureAudioUnlocked();
    setSlideIndex((current) => {
      if (totalSlides <= 0) {
        return 0;
      }
      const next = Math.min(totalSlides - 1, current + 1);
      if (next !== current) {
        musicRef.current?.playTransitionChime();
      }
      return next;
    });
  }, [totalSlides, ensureAudioUnlocked]);

  const handleClose = useCallback(() => {
    musicRef.current?.pause();
    void navigate("/settings");
  }, [navigate]);

  useEffect(() => {
    if (!summary) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goToNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goToPrevious();
      } else if (event.key === " ") {
        const target = event.target as HTMLElement | null;
        if (target && (target.tagName === "BUTTON" || target.tagName === "A")) {
          return;
        }
        event.preventDefault();
        setIsPaused((paused) => !paused);
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        toggleMute();
      } else if (event.key === "Escape") {
        event.preventDefault();
        handleClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [summary, goToNext, goToPrevious, toggleMute, handleClose]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current);
      }
    };
  }, []);

  async function handleRefresh() {
    setLoadProgress(INITIAL_PROGRESS);
    setSlideIndex(0);
    setIsPaused(false);
    await wrappedQuery.refetch();
  }

  async function handleDownloadPng() {
    if (!summary || isExportingPng) {
      return;
    }
    setIsExportingPng(true);
    try {
      const ok = await downloadWrappedCardPng(summary);
      if (ok) {
        toast.info("Tarjeta Wrapped descargada en PNG.");
      } else {
        toast.error("No se pudo generar la imagen en este navegador.");
      }
    } catch {
      toast.error("No se pudo exportar la tarjeta Wrapped.");
    } finally {
      setIsExportingPng(false);
    }
  }

  async function handleShare() {
    if (!summary || isExportingPng) {
      return;
    }
    setIsExportingPng(true);
    try {
      const shareText = buildWrappedShareText(summary);
      const blob = await createWrappedCardPngBlob(summary);
      const fileName = `modulo7-wrapped-${summary.yearLabel.replace(/[^0-9-]/g, "") || "anual"}.png`;

      if (typeof navigator.share === "function") {
        if (blob && typeof File === "function") {
          const imageFile = Reflect.construct(File, [
            [blob],
            fileName,
            { type: "image/png" },
          ]) as File;
          const canShareFiles =
            typeof navigator.canShare === "function" && navigator.canShare({ files: [imageFile] });
          if (canShareFiles) {
            await navigator.share({
              title: `Módulo 7.5 Wrapped ${summary.yearLabel}`,
              text: shareText,
              files: [imageFile],
            });
            return;
          }
        }
        await navigator.share({
          title: `Módulo 7.5 Wrapped ${summary.yearLabel}`,
          text: shareText,
        });
        return;
      }

      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(shareText);
        toast.info("Resumen copiado al portapapeles.");
        return;
      }

      const downloaded = await downloadWrappedCardPng(summary);
      if (downloaded) {
        toast.info("Tarjeta Wrapped descargada en PNG.");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      toast.error("No se pudo compartir tu Wrapped.");
    } finally {
      setIsExportingPng(false);
    }
  }

  function startHoldTimer() {
    suppressNextClickRef.current = false;
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
    }
    holdTimerRef.current = setTimeout(() => {
      setIsHolding(true);
      suppressNextClickRef.current = true;
    }, 210);
  }

  function clearHoldState() {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setIsHolding(false);
  }

  function handleTapZoneAction(action: () => void) {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    action();
  }

  if (wrappedQuery.isPending || (wrappedQuery.isFetching && !summary)) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#060609] px-6 text-center text-white">
        <div
          aria-hidden="true"
          className="wrapped-orb pointer-events-none absolute h-80 w-80 rounded-full bg-emerald-500/20 blur-3xl"
        />
        <div className="relative z-10 flex w-full max-w-xs flex-col items-center">
          <div className="relative mb-6 inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06]">
            <span
              aria-hidden="true"
              className="wrapped-pulse-ring absolute inset-0 rounded-2xl border border-emerald-400/70"
            />
            <Sparkle weight="fill" aria-hidden="true" className="h-6 w-6 text-emerald-400" />
          </div>
          <h2 className="text-xl font-bold tracking-tight">Preparando tu Wrapped</h2>
          <p className="mt-2 text-sm font-medium text-emerald-300">{loadProgress.stageLabel}</p>
          {loadProgress.detailLabel ? (
            <p className="mt-1 text-xs text-zinc-400">{loadProgress.detailLabel}</p>
          ) : null}

          <progress
            aria-label="Progreso de recopilación del Wrapped"
            max={100}
            value={loadProgress.percent}
            className="sr-only"
          />
          <div
            aria-hidden="true"
            className="mt-7 h-1 w-full overflow-hidden rounded-full bg-white/15"
          >
            <div
              className="h-full rounded-full bg-emerald-400 transition-all duration-300"
              style={{ width: `${Math.max(8, Math.min(100, loadProgress.percent))}%` }}
            />
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="mt-8 cursor-pointer rounded-full border border-white/15 bg-white/[0.06] px-5 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-white/12 hover:text-white"
          >
            Volver a Ajustes
          </button>
        </div>
      </div>
    );
  }

  if (wrappedQuery.isError || !summary || !activeSlide) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#060609] px-6 text-center text-white">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#0D0E14] p-7">
          <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
            <WarningCircle weight="fill" aria-hidden="true" className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-white">No se pudo generar tu Wrapped</h2>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            {!isOnline
              ? "Necesitas conexión a internet para consultar tus datos del último año en Canvas."
              : "Ocurrió un problema consultando la API de Canvas. Intenta nuevamente en unos segundos."}
          </p>
          <div className="mt-6 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              className="cursor-pointer rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-white/12 hover:text-white"
            >
              Volver
            </button>
            <button
              type="button"
              onClick={() => {
                void handleRefresh();
              }}
              className="cursor-pointer rounded-xl bg-white px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-zinc-200"
            >
              Reintentar
            </button>
          </div>
        </div>
      </div>
    );
  }

  const accentHex = activeSlide.accentHex;
  const durationStyle = {
    "--wrapped-duration": `${activeSlide.durationMs}ms`,
  } as CSSProperties;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#050507] text-white select-none sm:p-6">
      {/* Subtle full-viewport desktop ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden opacity-35 transition-all duration-700 sm:block"
        style={{
          background: `radial-gradient(circle at 50% 45%, ${accentHex}40 0%, transparent 62%)`,
        }}
      />

      {/* Desktop Left Navigation Arrow */}
      <button
        type="button"
        aria-label="Anterior"
        disabled={safeSlideIndex === 0}
        onClick={goToPrevious}
        className="relative z-20 mr-5 hidden h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white backdrop-blur-md transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-25 sm:inline-flex"
      >
        <CaretLeft weight="bold" aria-hidden="true" className="h-5 w-5" />
      </button>

      {/* Main 9:16 Story Stage (Full-screen on mobile, phone card on desktop) */}
      <section
        aria-label={`Historia Wrapped: ${activeSlide.label}`}
        onTouchStart={(event) => {
          touchStartXRef.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          const startX = touchStartXRef.current;
          touchStartXRef.current = null;
          const endX = event.changedTouches[0]?.clientX;
          if (startX === null || endX === undefined) {
            return;
          }
          const deltaX = endX - startX;
          if (deltaX <= -45) {
            suppressNextClickRef.current = true;
            goToNext();
          } else if (deltaX >= 45) {
            suppressNextClickRef.current = true;
            goToPrevious();
          }
        }}
        className="wrapped-dot-grid relative flex h-dvh w-full flex-col overflow-hidden bg-[#09090D] px-5 pt-4 pb-6 shadow-2xl sm:h-[min(89dvh,780px)] sm:max-w-[420px] sm:rounded-[2rem] sm:border sm:border-white/12"
      >
        {/* Semantic Spotify/Instagram-style tap & hold-to-pause zones */}
        <div className="pointer-events-none absolute inset-x-0 top-16 bottom-0 z-10 flex">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Diapositiva anterior"
            onPointerDown={startHoldTimer}
            onPointerUp={clearHoldState}
            onPointerCancel={clearHoldState}
            onPointerLeave={clearHoldState}
            onClick={() => {
              handleTapZoneAction(goToPrevious);
            }}
            className="pointer-events-auto h-full w-[32%] cursor-pointer bg-transparent focus:outline-none"
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label="Diapositiva siguiente"
            onPointerDown={startHoldTimer}
            onPointerUp={clearHoldState}
            onPointerCancel={clearHoldState}
            onPointerLeave={clearHoldState}
            onClick={() => {
              handleTapZoneAction(goToNext);
            }}
            className="pointer-events-auto h-full w-[68%] cursor-pointer bg-transparent focus:outline-none"
          />
        </div>
        {/* Minimalist single-accent radial spotlight */}
        <div
          aria-hidden="true"
          className="wrapped-orb pointer-events-none absolute -top-28 -right-24 h-72 w-72 rounded-full blur-3xl transition-colors duration-700"
          style={{ backgroundColor: `${accentHex}33` }}
        />
        <div
          aria-hidden="true"
          className="wrapped-orb pointer-events-none absolute -bottom-32 -left-24 h-72 w-72 rounded-full blur-3xl transition-colors duration-700"
          style={{ backgroundColor: `${accentHex}24`, animationDelay: "-4s" }}
        />

        {/* Subtle drifting ambient particles */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {AMBIENT_PARTICLES.map((particle) => {
            const pStyle = {
              left: particle.left,
              top: particle.top,
              width: `${particle.size}px`,
              height: `${particle.size}px`,
              backgroundColor: accentHex,
              "--particle-duration": particle.duration,
              "--particle-delay": particle.delay,
            } as CSSProperties;
            return (
              <span
                key={`${particle.left}-${particle.top}`}
                style={pStyle}
                className="wrapped-particle absolute rounded-full opacity-0"
              />
            );
          })}
        </div>

        {/* Ultra-thin Spotify/YouTube segmented progress bar */}
        <div
          className="relative z-20 flex items-center gap-1"
          role="tablist"
          aria-label="Diapositivas del Wrapped"
        >
          {slides.map((slide, index) => {
            const isPast = index < safeSlideIndex;
            const isCurrent = index === safeSlideIndex;
            const shouldAnimate = isCurrent && slide.durationMs > 0;

            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                aria-label={`Ir a ${slide.label} (${index + 1} de ${totalSlides})`}
                onClick={(event) => {
                  event.stopPropagation();
                  ensureAudioUnlocked();
                  setSlideIndex(index);
                }}
                className="group flex h-4 flex-1 cursor-pointer items-center"
              >
                <span className="block h-[3px] w-full overflow-hidden rounded-full bg-white/20 transition group-hover:bg-white/35">
                  {isPast ? (
                    <span className="block h-full w-full bg-white" />
                  ) : isCurrent ? (
                    shouldAnimate ? (
                      <span
                        key={`${slide.id}-${safeSlideIndex}`}
                        onAnimationEnd={goToNext}
                        style={{
                          ...durationStyle,
                          animationPlayState: effectivePaused ? "paused" : "running",
                        }}
                        className="wrapped-progress-active block h-full w-full bg-white"
                      />
                    ) : (
                      <span className="block h-full w-full bg-white" />
                    )
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>

        {/* Minimal Story Header Bar */}
        <div className="relative z-20 mt-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full transition-colors duration-500"
              style={{ backgroundColor: accentHex }}
            />
            <span className="truncate font-mono text-[11px] font-semibold tracking-wider text-zinc-300 uppercase">
              Wrapped {summary.yearLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {/* Background music mute/unmute button with live equalizer */}
            <button
              type="button"
              aria-label={isMuted ? "Activar música de fondo" : "Silenciar música de fondo"}
              title={isMuted ? "Activar música (M)" : "Silenciar música (M)"}
              onClick={(event) => {
                event.stopPropagation();
                toggleMute();
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-white/10 px-2.5 text-white transition hover:bg-white/20"
            >
              {isMuted ? (
                <SpeakerSlash
                  weight="bold"
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-zinc-400"
                />
              ) : isMusicActive ? (
                <span aria-hidden="true" className="flex h-3 items-end gap-[2px]">
                  <span
                    className="wrapped-eq-bar w-[2px] rounded-full bg-white"
                    style={{ height: "100%", animationDelay: "0ms" }}
                  />
                  <span
                    className="wrapped-eq-bar w-[2px] rounded-full bg-white"
                    style={{ height: "100%", animationDelay: "220ms" }}
                  />
                  <span
                    className="wrapped-eq-bar w-[2px] rounded-full bg-white"
                    style={{ height: "100%", animationDelay: "410ms" }}
                  />
                </span>
              ) : (
                <SpeakerHigh weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
              )}
            </button>

            {!isLastSlide ? (
              <button
                type="button"
                aria-label={isPaused ? "Reanudar reproducción" : "Pausar reproducción"}
                title={isPaused ? "Reanudar (Espacio)" : "Pausar (Espacio)"}
                onClick={(event) => {
                  event.stopPropagation();
                  setIsPaused((paused) => !paused);
                }}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
              >
                {isPaused ? (
                  <Play weight="fill" aria-hidden="true" className="h-3.5 w-3.5" />
                ) : (
                  <Pause weight="fill" aria-hidden="true" className="h-3.5 w-3.5" />
                )}
              </button>
            ) : null}

            <button
              type="button"
              aria-label="Actualizar datos de Canvas"
              title="Actualizar datos"
              disabled={wrappedQuery.isFetching}
              onClick={(event) => {
                event.stopPropagation();
                void handleRefresh();
              }}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              <ArrowClockwise
                weight="bold"
                aria-hidden="true"
                className={`h-3.5 w-3.5 ${wrappedQuery.isFetching ? "animate-spin" : ""}`}
              />
            </button>

            <button
              type="button"
              aria-label="Cerrar Wrapped"
              title="Cerrar (Esc)"
              onClick={(event) => {
                event.stopPropagation();
                handleClose();
              }}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
            >
              <X weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Active Slide Content */}
        <div
          key={activeSlide.id}
          className="wrapped-slide-enter pointer-events-none relative z-20 mt-4 min-h-0 flex-1 overflow-y-auto"
        >
          <WrappedSlideContent
            slide={activeSlide}
            summary={summary}
            isExportingPng={isExportingPng}
            onDownloadPng={() => {
              void handleDownloadPng();
            }}
            onShare={() => {
              void handleShare();
            }}
            onReplay={() => {
              ensureAudioUnlocked();
              setSlideIndex(0);
              setIsPaused(false);
            }}
          />
        </div>

        {/* Subtle bottom indicator */}
        <div className="relative z-10 mt-3 flex items-center justify-between text-[10px] font-medium text-zinc-500">
          <span>
            {safeSlideIndex + 1} / {totalSlides}
          </span>
          <span>{isHolding ? "En pausa" : activeSlide.label}</span>
        </div>
      </section>

      {/* Desktop Right Navigation Arrow */}
      <button
        type="button"
        aria-label="Siguiente"
        disabled={isLastSlide}
        onClick={goToNext}
        className="relative z-20 ml-5 hidden h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white backdrop-blur-md transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-25 sm:inline-flex"
      >
        <CaretRight weight="bold" aria-hidden="true" className="h-5 w-5" />
      </button>
    </div>
  );
}
