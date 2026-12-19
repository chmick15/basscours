export type MetronomeSound = 'woodblock' | 'digital' | 'rimshot' | 'hihat' | 'cowbell';
export type MetronomeSubdivision = 1 | 2 | 3 | 4;

export interface MetronomeConfig {
  sound: MetronomeSound;
  volume: number; // 0..1.5
  accentDownbeat: boolean;
  subdivision: MetronomeSubdivision;
  countInBars: 1 | 2;
}

export const DEFAULT_METRONOME_CONFIG: MetronomeConfig = {
  sound: 'woodblock',
  volume: 0.9,
  accentDownbeat: true,
  subdivision: 1,
  countInBars: 1,
};

export const METRONOME_SOUND_OPTIONS: Array<{ id: MetronomeSound; label: string }> = [
  { id: 'woodblock', label: 'Woodblock studio' },
  { id: 'digital', label: 'Clic digital' },
  { id: 'rimshot', label: 'Baguette (Rim)' },
  { id: 'hihat', label: 'Charley fermé' },
  { id: 'cowbell', label: 'Cloche (Cowbell)' },
];

export const METRONOME_SUBDIVISION_OPTIONS: Array<{ value: MetronomeSubdivision; label: string }> = [
  { value: 1, label: 'Noires (1×)' },
  { value: 2, label: 'Croches (2×)' },
  { value: 3, label: 'Triolets (3×)' },
  { value: 4, label: 'Doubles (4×)' },
];

const STORAGE_KEY = 'basscours_metronome_cfg_v1';

export function loadMetronomeConfig(): MetronomeConfig {
  if (typeof localStorage === 'undefined') return DEFAULT_METRONOME_CONFIG;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_METRONOME_CONFIG;
    const parsed = JSON.parse(raw) as Partial<MetronomeConfig>;
    return {
      sound: METRONOME_SOUND_OPTIONS.some((o) => o.id === parsed.sound)
        ? (parsed.sound as MetronomeSound)
        : DEFAULT_METRONOME_CONFIG.sound,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1.5, parsed.volume))
          : DEFAULT_METRONOME_CONFIG.volume,
      accentDownbeat:
        typeof parsed.accentDownbeat === 'boolean'
          ? parsed.accentDownbeat
          : DEFAULT_METRONOME_CONFIG.accentDownbeat,
      subdivision:
        parsed.subdivision === 1 ||
        parsed.subdivision === 2 ||
        parsed.subdivision === 3 ||
        parsed.subdivision === 4
          ? parsed.subdivision
          : DEFAULT_METRONOME_CONFIG.subdivision,
      countInBars: parsed.countInBars === 2 ? 2 : 1,
    };
  } catch {
    return DEFAULT_METRONOME_CONFIG;
  }
}

export function saveMetronomeConfig(cfg: MetronomeConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

let sharedCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getMetronomeAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctx({ latencyHint: 'interactive' });
    noiseBuffer = null;
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const len = Math.floor(ctx.sampleRate * 0.08);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    ch[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buf;
  return buf;
}

export type ClickKind = 'downbeat' | 'beat' | 'subdivision';

interface ScheduledClickNodes {
  out: GainNode;
  sources: AudioScheduledSourceNode[];
}

function scheduleClickAtTime(
  ctx: AudioContext,
  cfg: MetronomeConfig,
  kind: ClickKind,
  t: number
): ScheduledClickNodes | null {
  if (cfg.volume <= 0.01) return null;

  const useAccent = kind === 'downbeat' && cfg.accentDownbeat;
  const level =
    cfg.volume *
    (useAccent ? 1.0 : kind === 'subdivision' ? 0.42 : 0.72);

  const out = ctx.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.connect(ctx.destination);
  const sources: AudioScheduledSourceNode[] = [];

  switch (cfg.sound) {
    case 'digital': {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const freq = useAccent ? 1760 : kind === 'subdivision' ? 880 : 1175;
      osc.frequency.setValueAtTime(freq, t);
      out.gain.exponentialRampToValueAtTime(Math.max(0.01, level * 0.55), t + 0.002);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
      osc.connect(out);
      osc.start(t);
      osc.stop(t + 0.04);
      sources.push(osc);
      break;
    }

    case 'rimshot': {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(useAccent ? 490 : 390, t);
      osc.frequency.exponentialRampToValueAtTime(175, t + 0.028);

      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(useAccent ? 2800 : 2100, t);
      hp.Q.setValueAtTime(2.4, t);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(level * 0.8, t);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.032);

      out.gain.exponentialRampToValueAtTime(Math.max(0.01, level * 0.65), t + 0.002);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);

      osc.connect(out);
      noise.connect(hp);
      hp.connect(noiseGain);
      noiseGain.connect(out);
      osc.start(t);
      osc.stop(t + 0.05);
      noise.start(t);
      noise.stop(t + 0.04);
      sources.push(osc, noise);
      break;
    }

    case 'hihat': {
      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(useAccent ? 5800 : 7200, t);

      out.gain.exponentialRampToValueAtTime(Math.max(0.01, level * 0.55), t + 0.002);
      out.gain.exponentialRampToValueAtTime(0.0001, t + (useAccent ? 0.065 : 0.04));

      noise.connect(hp);
      hp.connect(out);
      noise.start(t);
      noise.stop(t + 0.075);
      sources.push(noise);
      break;
    }

    case 'cowbell': {
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = 'square';
      o2.type = 'square';
      const base = useAccent ? 640 : kind === 'subdivision' ? 460 : 540;
      o1.frequency.setValueAtTime(base, t);
      o2.frequency.setValueAtTime(base * 1.48, t);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(base * 1.35, t);
      bp.Q.setValueAtTime(3.0, t);

      out.gain.exponentialRampToValueAtTime(Math.max(0.01, level * 0.36), t + 0.003);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);

      o1.connect(bp);
      o2.connect(bp);
      bp.connect(out);
      o1.start(t);
      o2.start(t);
      o1.stop(t + 0.1);
      o2.stop(t + 0.1);
      sources.push(o1, o2);
      break;
    }

    case 'woodblock':
    default: {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const startFreq = useAccent ? 1280 : kind === 'subdivision' ? 760 : 940;
      osc.frequency.setValueAtTime(startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(startFreq * 0.62, t + 0.028);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(startFreq, t);
      bp.Q.setValueAtTime(3.5, t);

      out.gain.exponentialRampToValueAtTime(Math.max(0.01, level * 0.7), t + 0.002);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

      osc.connect(bp);
      bp.connect(out);
      osc.start(t);
      osc.stop(t + 0.06);
      sources.push(osc);
      break;
    }
  }

  return { out, sources };
}

export function preloadMetronomeAudio(): void {
  getMetronomeAudioCtx();
}

export function playMetronomeClick(
  cfg: MetronomeConfig,
  kind: ClickKind = 'beat',
  atTimeOffsetSec = 0
): void {
  const ctx = getMetronomeAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime + Math.max(0, atTimeOffsetSec);
  scheduleClickAtTime(ctx, cfg, kind, t);
}

export interface CountInScheduleOptions {
  beatsPerBar: number;
  bpm: number;
  onVisualBeat: (beatIdx: number) => void;
  onComplete: () => void;
}

export interface CountInHandle {
  cancel: () => void;
}

/**
 * Schedules every count-in click directly on the Web Audio hardware clock so beats
 * do not drift under JS event-loop load. A lightweight rAF loop only updates the
 * visual beat cursor and fires onComplete on the exact downbeat.
 */
export function scheduleCountIn(
  cfg: MetronomeConfig,
  options: CountInScheduleOptions
): CountInHandle {
  const beatsPerBar = Math.max(1, options.beatsPerBar);
  const totalBeats = beatsPerBar * cfg.countInBars;
  const beatSec = 60 / Math.max(30, options.bpm);
  const ctx = getMetronomeAudioCtx();

  let cancelled = false;
  let rafId: number | null = null;
  let fallbackTimerId: number | null = null;
  const scheduledNodes: ScheduledClickNodes[] = [];

  if (!ctx) {
    // Fallback timer path only if Web Audio is unavailable in the environment.
    const startMs = performance.now();
    let lastShownBeat = -1;
    const poll = () => {
      if (cancelled) return;
      const elapsedSec = (performance.now() - startMs) / 1000;
      if (elapsedSec >= totalBeats * beatSec) {
        options.onComplete();
        return;
      }
      const beatNum = Math.floor(elapsedSec / beatSec);
      if (beatNum !== lastShownBeat) {
        lastShownBeat = beatNum;
        options.onVisualBeat(beatNum % beatsPerBar);
      }
      fallbackTimerId = window.setTimeout(poll, 20);
    };
    poll();
    return {
      cancel: () => {
        cancelled = true;
        if (fallbackTimerId !== null) {
          window.clearTimeout(fallbackTimerId);
          fallbackTimerId = null;
        }
      },
    };
  }

  // Small lead time avoids clipping the very first sample while staying imperceptible.
  const leadSec = 0.03;
  const startTime = ctx.currentTime + leadSec;
  const endTime = startTime + totalBeats * beatSec;

  for (let i = 0; i < totalBeats; i++) {
    const kind: ClickKind = i % beatsPerBar === 0 ? 'downbeat' : 'beat';
    const nodes = scheduleClickAtTime(ctx, cfg, kind, startTime + i * beatSec);
    if (nodes) scheduledNodes.push(nodes);
  }

  let lastShownBeat = -1;
  const syncVisual = () => {
    if (cancelled) return;
    const now = ctx.currentTime;
    if (now >= endTime) {
      cancelled = true;
      options.onComplete();
      return;
    }
    if (now >= startTime) {
      const beatNum = Math.min(totalBeats - 1, Math.floor((now - startTime) / beatSec));
      if (beatNum !== lastShownBeat) {
        lastShownBeat = beatNum;
        options.onVisualBeat(beatNum % beatsPerBar);
      }
    }
    rafId = window.requestAnimationFrame(syncVisual);
  };
  rafId = window.requestAnimationFrame(syncVisual);

  return {
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (fallbackTimerId !== null) {
        window.clearTimeout(fallbackTimerId);
        fallbackTimerId = null;
      }
      for (const entry of scheduledNodes) {
        for (const src of entry.sources) {
          try {
            src.stop();
          } catch {
            // Already stopped
          }
          try {
            src.disconnect();
          } catch {
            // Already disconnected
          }
        }
        try {
          entry.out.disconnect();
        } catch {
          // Already disconnected
        }
      }
      scheduledNodes.length = 0;
    },
  };
}
