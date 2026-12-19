/**
 * Procedural House background music engine built with the native Web Audio API.
 * Mirrors the "House" track from gitwrapped.site (122 BPM, ii–V–I–vi jazz-house chords,
 * four-on-the-floor kick, offbeat square bass & open hat, triple-burst clap, syncopated
 * triangle chord stabs) — zero external libraries or audio files.
 */

export interface WrappedMusicController {
  start: () => Promise<boolean>;
  pause: () => void;
  resume: () => Promise<boolean>;
  setMuted: (muted: boolean) => void;
  isPlaying: () => boolean;
  isMuted: () => boolean;
  playTransitionChime: () => void;
  dispose: () => void;
}

const HOUSE_BPM = 122;
const STEP_SECONDS = 60 / HOUSE_BPM / 2; // 8th-note grid (~245.9 ms per step)
const MASTER_VOLUME = 0.6;
const SCHEDULE_AHEAD_SECONDS = 0.2;
const SCHEDULER_INTERVAL_MS = 50;

// [bassMidi, chordMidiNotes[]] — Dm7 -> G7 -> Cmaj7 -> Am7
const HOUSE_CHORDS: ReadonlyArray<readonly [number, readonly number[]]> = [
  [50, [62, 65, 69, 72]],
  [43, [59, 62, 65, 69]],
  [48, [60, 64, 67, 71]],
  [45, [60, 64, 67, 69]],
];

const CHORD_STAB_STEPS = new Set([3, 6, 11]);
const CLAP_OFFSETS = [0, 0.012, 0.024] as const;

function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

function resolveAudioContextConstructor(): typeof AudioContext | null {
  if (typeof globalThis === "undefined") {
    return null;
  }
  const scope = globalThis as typeof globalThis & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

function createNoiseBuffer(audioCtx: AudioContext): AudioBuffer {
  const length = Math.floor(audioCtx.sampleRate * 0.3);
  const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    channel[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function createWrappedMusicController(): WrappedMusicController {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let synthFilter: BiquadFilterNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let schedulerId: ReturnType<typeof setInterval> | null = null;
  let stepIndex = 0;
  let nextStepTime = 0;
  let playing = false;
  let muted = false;
  let disposed = false;

  function ensureGraph(): AudioContext | null {
    if (disposed) {
      return null;
    }
    if (ctx && masterGain && synthFilter && noiseBuffer) {
      return ctx;
    }
    const AudioCtx = resolveAudioContextConstructor();
    if (!AudioCtx) {
      return null;
    }
    try {
      const audioCtx = new AudioCtx();
      const master = audioCtx.createGain();
      master.gain.value = 0;

      const filter = audioCtx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 2_400;

      filter.connect(master);
      master.connect(audioCtx.destination);

      ctx = audioCtx;
      masterGain = master;
      synthFilter = filter;
      noiseBuffer = createNoiseBuffer(audioCtx);
      return audioCtx;
    } catch {
      return null;
    }
  }

  function applyGain(targetVolume: number, rampSeconds: number): void {
    if (!ctx || !masterGain) {
      return;
    }
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(targetVolume, now + rampSeconds);
  }

  function scheduleTone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    attack = 0.01,
  ): void {
    if (!ctx || !synthFilter) {
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;

    gain.gain.setValueAtTime(0, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(synthFilter);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }

  function scheduleNoise(
    startTime: number,
    volume: number,
    duration: number,
    filterType: BiquadFilterType,
    frequency: number,
  ): void {
    if (!ctx || !masterGain || !noiseBuffer) {
      return;
    }
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    source.buffer = noiseBuffer;
    filter.type = filterType;
    filter.frequency.value = frequency;

    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    source.start(startTime);
    source.stop(startTime + duration + 0.02);
  }

  function scheduleKick(startTime: number, volume = 0.5): void {
    if (!ctx || !masterGain) {
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(120, startTime);
    osc.frequency.exponentialRampToValueAtTime(40, startTime + 0.15);

    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.3);

    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(startTime);
    osc.stop(startTime + 0.35);
  }

  function scheduleHat(startTime: number, volume: number, duration = 0.05): void {
    scheduleNoise(startTime, volume, duration, "highpass", 7_000);
  }

  function scheduleClap(startTime: number, volume: number): void {
    for (const offset of CLAP_OFFSETS) {
      scheduleNoise(startTime + offset, volume, 0.12, "bandpass", 1_200);
    }
  }

  function scheduleAhead(): void {
    if (!ctx || !playing || muted || ctx.state !== "running") {
      return;
    }
    const horizon = ctx.currentTime + SCHEDULE_AHEAD_SECONDS;
    if (nextStepTime < ctx.currentTime - 0.1) {
      nextStepTime = ctx.currentTime + 0.05;
    }

    while (nextStepTime < horizon) {
      const chordIndex = Math.floor(stepIndex / 16) % HOUSE_CHORDS.length;
      const chord = HOUSE_CHORDS[chordIndex];
      const localStep = stepIndex % 16;

      if (chord) {
        const [bassMidi, chordNotes] = chord;
        if (localStep % 4 === 0) {
          scheduleKick(nextStepTime);
        }
        if (localStep % 4 === 2) {
          scheduleHat(nextStepTime, 0.07, 0.12);
          scheduleTone(midiToHz(bassMidi), nextStepTime, 1.2 * STEP_SECONDS, "square", 0.07);
        }
        if (localStep % 8 === 4) {
          scheduleClap(nextStepTime, 0.16);
        }
        if (CHORD_STAB_STEPS.has(localStep)) {
          for (const noteMidi of chordNotes) {
            scheduleTone(
              midiToHz(noteMidi),
              nextStepTime,
              1.1 * STEP_SECONDS,
              "triangle",
              0.045,
              0.005,
            );
          }
        }
      }

      stepIndex += 1;
      nextStepTime += STEP_SECONDS;
    }
  }

  function startScheduler(): void {
    if (!ctx || schedulerId !== null) {
      return;
    }
    nextStepTime = ctx.currentTime + 0.05;
    schedulerId = setInterval(scheduleAhead, SCHEDULER_INTERVAL_MS);
    scheduleAhead();
  }

  function stopScheduler(): void {
    if (schedulerId !== null) {
      clearInterval(schedulerId);
      schedulerId = null;
    }
  }

  return {
    async start(): Promise<boolean> {
      const audioCtx = ensureGraph();
      if (!audioCtx) {
        return false;
      }
      try {
        if (audioCtx.state === "suspended") {
          await audioCtx.resume();
        }
      } catch {
        return false;
      }
      if (audioCtx.state !== "running") {
        return false;
      }
      playing = true;
      applyGain(muted ? 0 : MASTER_VOLUME, 0.8);
      startScheduler();
      return true;
    },

    pause(): void {
      playing = false;
      stopScheduler();
      applyGain(0, 0.3);
    },

    async resume(): Promise<boolean> {
      if (disposed) {
        return false;
      }
      return this.start();
    },

    setMuted(nextMuted: boolean): void {
      muted = nextMuted;
      if (!ctx || !masterGain) {
        return;
      }
      if (muted) {
        stopScheduler();
        applyGain(0, 0.18);
      } else if (playing) {
        applyGain(MASTER_VOLUME, 0.25);
        startScheduler();
      }
    },

    isPlaying(): boolean {
      return playing && !muted;
    },

    isMuted(): boolean {
      return muted;
    },

    playTransitionChime(): void {
      if (!ctx || !synthFilter || !playing || muted || ctx.state !== "running") {
        return;
      }
      scheduleTone(midiToHz(74), ctx.currentTime + 0.01, 0.18, "triangle", 0.04, 0.005);
    },

    dispose(): void {
      disposed = true;
      playing = false;
      stopScheduler();
      noiseBuffer = null;
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
        masterGain = null;
        synthFilter = null;
      }
    },
  };
}
