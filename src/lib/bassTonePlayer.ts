let sharedToneCtx: AudioContext | null = null;

function getToneContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedToneCtx || sharedToneCtx.state === 'closed') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedToneCtx = new AudioCtx();
  }
  if (sharedToneCtx.state === 'suspended') {
    void sharedToneCtx.resume().catch(() => {});
  }
  return sharedToneCtx;
}

/**
 * Plays a warm electric-bass-style reference pitch using gentle additive harmonics
 * so low notes like E1 (41.2 Hz) remain clearly audible even on small laptop speakers.
 */
export function playBassReferenceHz(freqHz: number, durationSec = 1.4, volume = 0.28): void {
  const ctx = getToneContext();
  if (!ctx || !Number.isFinite(freqHz) || freqHz <= 0) return;

  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, now);
  master.gain.linearRampToValueAtTime(volume, now + 0.018);
  master.gain.exponentialRampToValueAtTime(volume * 0.45, now + 0.22);
  master.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(1800, freqHz * 8.5), now);
  filter.frequency.exponentialRampToValueAtTime(Math.max(220, freqHz * 3.2), now + durationSec * 0.8);
  filter.Q.value = 1.2;

  filter.connect(master);
  master.connect(ctx.destination);

  const partials: Array<{ mult: number; gain: number; type: OscillatorType }> = [
    { mult: 1, gain: 0.55, type: 'triangle' },
    { mult: 2, gain: 0.34, type: 'triangle' },
    { mult: 3, gain: 0.18, type: 'sine' },
    { mult: 4, gain: 0.08, type: 'sine' },
  ];

  for (const p of partials) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = p.type;
    osc.frequency.setValueAtTime(freqHz * p.mult, now);
    g.gain.setValueAtTime(p.gain, now);
    osc.connect(g);
    g.connect(filter);
    osc.start(now);
    osc.stop(now + durationSec + 0.04);
  }
}

export function playBassReferenceMidi(midi: number, durationSec = 1.15, volume = 0.26): void {
  const hz = 440 * Math.pow(2, (midi - 69) / 12);
  playBassReferenceHz(hz, durationSec, volume);
}
