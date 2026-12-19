import { midiToNoteInfo, FormattedNoteInfo } from './noteHelpers';

export interface PitchDetectionResult {
  frequencyHz: number;
  midi: number;
  cents: number;
  confidence: number;
  rms: number;
  note: FormattedNoteInfo;
}

export type BassTuningPresetId = '4-standard' | '4-drop-d' | '5-standard';

export interface BassStringTarget {
  label: string;
  latin: string;
  midi: number;
  hz: number;
}

export const BASS_TUNING_PRESETS: Record<
  BassTuningPresetId,
  { label: string; strings: BassStringTarget[] }
> = {
  '4-standard': {
    label: '4 cordes (E A D G)',
    strings: [
      { label: 'E1', latin: 'Mi1', midi: 28, hz: 41.2 },
      { label: 'A1', latin: 'La1', midi: 33, hz: 55.0 },
      { label: 'D2', latin: 'Ré2', midi: 38, hz: 73.42 },
      { label: 'G2', latin: 'Sol2', midi: 43, hz: 98.0 },
    ],
  },
  '4-drop-d': {
    label: '4 cordes Drop D (D A D G)',
    strings: [
      { label: 'D1', latin: 'Ré1', midi: 26, hz: 36.71 },
      { label: 'A1', latin: 'La1', midi: 33, hz: 55.0 },
      { label: 'D2', latin: 'Ré2', midi: 38, hz: 73.42 },
      { label: 'G2', latin: 'Sol2', midi: 43, hz: 98.0 },
    ],
  },
  '5-standard': {
    label: '5 cordes (B E A D G)',
    strings: [
      { label: 'B0', latin: 'Si0', midi: 23, hz: 30.87 },
      { label: 'E1', latin: 'Mi1', midi: 28, hz: 41.2 },
      { label: 'A1', latin: 'La1', midi: 33, hz: 55.0 },
      { label: 'D2', latin: 'Ré2', midi: 38, hz: 73.42 },
      { label: 'G2', latin: 'Sol2', midi: 43, hz: 98.0 },
    ],
  },
};

let decimatedScratch = new Float32Array(0);
let yinScratch = new Float32Array(0);

/**
 * YIN fundamental frequency detector tuned specifically for electric/acoustic bass
 * (28 Hz B0 up to 460 Hz high bass frets), preventing octave-up harmonic lock.
 *
 * Uses box-filter decimation toward ~22-24 kHz so 48 kHz / 96 kHz audio interfaces
 * run 4x-16x faster without losing bass fundamental precision (< 1 cent via parabolic fit).
 */
export function detectBassPitchYin(
  samples: Float32Array,
  sampleRate: number,
  rmsThreshold = 0.008
): PitchDetectionResult | null {
  const rawLen = samples.length;
  if (rawLen < 128 || !sampleRate) return null;

  let mean = 0;
  for (let i = 0; i < rawLen; i++) {
    mean += samples[i];
  }
  mean /= rawLen;

  let energy = 0;
  for (let i = 0; i < rawLen; i++) {
    const centered = samples[i] - mean;
    energy += centered * centered;
  }
  const rms = Math.sqrt(energy / rawLen);
  if (rms < rmsThreshold) return null;

  // Target ~20-26 kHz effective rate (Nyquist 10-13 kHz, far above bass 27-480 Hz).
  const factor = Math.max(1, Math.min(4, Math.floor(sampleRate / 22000)));
  const n = Math.floor(rawLen / factor);
  const halfLen = n >> 1;
  if (halfLen < 64) return null;

  if (decimatedScratch.length < n) {
    decimatedScratch = new Float32Array(n);
  }
  const signal = decimatedScratch;
  const invFactor = 1 / factor;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const base = i * factor;
    for (let k = 0; k < factor; k++) {
      sum += samples[base + k] - mean;
    }
    signal[i] = sum * invFactor;
  }

  const effectiveRate = sampleRate / factor;
  const minTau = Math.max(8, Math.floor(effectiveRate / 480));
  const maxTau = Math.min(halfLen - 2, Math.ceil(effectiveRate / 27));
  if (maxTau <= minTau + 4) return null;

  if (yinScratch.length < maxTau + 1) {
    yinScratch = new Float32Array(maxTau + 1);
  }
  const yin = yinScratch;
  yin[0] = 1;

  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    let diff = 0;
    for (let i = 0; i < halfLen; i++) {
      const delta = signal[i] - signal[i + tau];
      diff += delta * delta;
    }
    runningSum += diff;
    yin[tau] = runningSum > 0 ? (diff * tau) / runningSum : 1;
  }

  const threshold = 0.18;
  let tauEstimate = -1;

  for (let tau = minTau; tau <= maxTau; tau++) {
    if (yin[tau] < threshold) {
      while (tau + 1 <= maxTau && yin[tau + 1] < yin[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  if (tauEstimate === -1) {
    return null;
  }

  // Parabolic interpolation around tauEstimate for sub-sample precision (< 1 cent)
  let betterTau = tauEstimate;
  if (tauEstimate > minTau && tauEstimate < maxTau) {
    const s0 = yin[tauEstimate - 1];
    const s1 = yin[tauEstimate];
    const s2 = yin[tauEstimate + 1];
    const denom = 2 * s1 - s2 - s0;
    if (Math.abs(denom) > 1e-6) {
      betterTau = tauEstimate + (s2 - s0) / (2 * denom);
    }
  }

  const frequencyHz = effectiveRate / betterTau;
  if (!Number.isFinite(frequencyHz) || frequencyHz < 26 || frequencyHz > 500) {
    return null;
  }

  const midiFloat = 69 + 12 * Math.log2(frequencyHz / 440);
  const midi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midi) * 100);
  const confidence = Math.max(0, Math.min(1, 1 - yin[tauEstimate]));
  const note = midiToNoteInfo(midi);

  return {
    frequencyHz,
    midi,
    cents,
    confidence,
    rms,
    note,
  };
}

export function findNearestStringTarget(
  frequencyHz: number,
  presetId: BassTuningPresetId
): BassStringTarget {
  const strings = BASS_TUNING_PRESETS[presetId].strings;
  let closest = strings[0];
  let minDiff = Infinity;
  for (const str of strings) {
    const diff = Math.abs(Math.log2(frequencyHz / str.hz));
    if (diff < minDiff) {
      minDiff = diff;
      closest = str;
    }
  }
  return closest;
}
