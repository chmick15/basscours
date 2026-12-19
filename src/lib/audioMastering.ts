export type MasteringPreset = 'songsterr' | 'bass_focus' | 'natural';

interface MasteringChain {
  ctx: BaseAudioContext;
  input: GainNode;
  lowPunch: BiquadFilterNode;
  mudCut: BiquadFilterNode;
  presence: BiquadFilterNode;
  air: BiquadFilterNode;
  warmthDrive: WaveShaperNode;
  dryGain: GainNode;
  wetGain: GainNode;
  compressor: DynamicsCompressorNode;
  limiter: DynamicsCompressorNode;
  makeup: GainNode;
}

const MASTER_TAG = '__bassCoursMasteringNode';
const chainsByContext = new WeakMap<BaseAudioContext, MasteringChain>();
const activeChains = new Set<MasteringChain>();

let currentPreset: MasteringPreset = 'songsterr';
let hookInstalled = false;

interface PresetTuning {
  lowPunchDb: number;
  mudCutFreq: number;
  mudCutDb: number;
  presenceFreq: number;
  presenceDb: number;
  airDb: number;
  tubeDrive: number;
  wetLevel: number;
  dryLevel: number;
  compThreshold: number;
  compRatio: number;
  makeupGain: number;
}

export const MASTERING_PRESET_INFO: Record<
  MasteringPreset,
  { label: string; description: string }
> = {
  songsterr: {
    label: 'Songsterr',
    description: 'Mix studio naturel : corps boisé guitare, grave tendu & aigus doux',
  },
  bass_focus: {
    label: 'Focus Basse',
    description: 'Grain ampli basse Ampeg (+7,5 dB graves, harmoniques chaudes & attaque)',
  },
  natural: {
    label: 'Naturel',
    description: 'SoundFont brut sans égalisation ni saturation ni réverbération',
  },
};

const PRESET_TUNINGS: Record<MasteringPreset, PresetTuning> = {
  songsterr: {
    lowPunchDb: 2.0,
    mudCutFreq: 195,
    mudCutDb: 1.6,
    presenceFreq: 2100,
    presenceDb: 0.6,
    airDb: -1.4,
    tubeDrive: 0,
    wetLevel: 0.04,
    dryLevel: 0.97,
    compThreshold: -14,
    compRatio: 2.4,
    makeupGain: 1.08,
  },
  bass_focus: {
    lowPunchDb: 7.5,
    mudCutFreq: 340,
    mudCutDb: -4.8,
    presenceFreq: 2050,
    presenceDb: 4.5,
    airDb: 0.5,
    tubeDrive: 1.55,
    wetLevel: 0.03,
    dryLevel: 0.98,
    compThreshold: -18,
    compRatio: 4.2,
    makeupGain: 1.18,
  },
  natural: {
    lowPunchDb: 0,
    mudCutFreq: 285,
    mudCutDb: 0,
    presenceFreq: 2400,
    presenceDb: 0,
    airDb: 0,
    tubeDrive: 0,
    wetLevel: 0,
    dryLevel: 1.0,
    compThreshold: -4,
    compRatio: 1.2,
    makeupGain: 1.0,
  },
};

function tagNode<T extends AudioNode>(node: T): T {
  (node as unknown as Record<string, boolean>)[MASTER_TAG] = true;
  return node;
}

function setParamSmooth(param: AudioParam, value: number, now: number): void {
  try {
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, 0.015);
  } catch {
    param.value = value;
  }
}

function buildTubeWarmthCurve(drive: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  if (drive <= 0) {
    for (let i = 0; i < samples; i++) {
      curve[i] = (i * 2) / (samples - 1) - 1;
    }
    return curve;
  }
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    // Gentle asymmetric tube curve to enrich low-end bass harmonics without harsh clipping
    const shaped = Math.tanh(x * drive + 0.06 * x * x * drive) / Math.max(0.001, norm);
    curve[i] = Math.max(-1, Math.min(1, shaped * 0.94));
  }
  return curve;
}

const LINEAR_CURVE = buildTubeWarmthCurve(0);
const SONGSTERR_CURVE = buildTubeWarmthCurve(1.25);
const BASS_FOCUS_CURVE = buildTubeWarmthCurve(1.55);

function createStudioRoomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const durationSec = 0.16;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = ch === 0 ? 1337 : 7331;
    for (let i = 0; i < length; i++) {
      seed = (seed * 16807) % 2147483647;
      const white = (seed / 2147483647) * 2 - 1;
      const t = i / length;
      const env = Math.pow(1 - t, 2.6);
      const prev = i > 0 ? data[i - 1] : 0;
      data[i] = prev * 0.42 + white * env * 0.26;
    }
  }
  return buffer;
}

function applyPresetToChain(chain: MasteringChain, preset: MasteringPreset): void {
  const t = PRESET_TUNINGS[preset];
  const now = chain.ctx.currentTime || 0;

  chain.warmthDrive.curve =
    preset === 'bass_focus'
      ? BASS_FOCUS_CURVE
      : preset === 'songsterr'
      ? SONGSTERR_CURVE
      : LINEAR_CURVE;

  setParamSmooth(chain.lowPunch.gain, t.lowPunchDb, now);
  setParamSmooth(chain.mudCut.frequency, t.mudCutFreq, now);
  setParamSmooth(chain.mudCut.gain, t.mudCutDb, now);
  setParamSmooth(chain.presence.frequency, t.presenceFreq, now);
  setParamSmooth(chain.presence.gain, t.presenceDb, now);
  setParamSmooth(chain.air.gain, t.airDb, now);
  setParamSmooth(chain.wetGain.gain, t.wetLevel, now);
  setParamSmooth(chain.dryGain.gain, t.dryLevel, now);
  setParamSmooth(chain.compressor.threshold, t.compThreshold, now);
  setParamSmooth(chain.compressor.ratio, t.compRatio, now);
  setParamSmooth(chain.makeup.gain, t.makeupGain, now);
}

type RawConnectFn = (
  this: AudioNode,
  destination: AudioNode | AudioParam,
  output?: number,
  input?: number
) => AudioNode | void;

function getOrCreateChain(
  ctx: BaseAudioContext,
  rawConnect: RawConnectFn
): MasteringChain {
  const existing = chainsByContext.get(ctx);
  if (existing) return existing;

  const input = tagNode(ctx.createGain());
  input.gain.value = 1.0;

  const subTight = tagNode(ctx.createBiquadFilter());
  subTight.type = 'highpass';
  subTight.frequency.value = 32;
  subTight.Q.value = 0.707;

  const lowPunch = tagNode(ctx.createBiquadFilter());
  lowPunch.type = 'lowshelf';
  lowPunch.frequency.value = 85;

  const mudCut = tagNode(ctx.createBiquadFilter());
  mudCut.type = 'peaking';
  mudCut.frequency.value = 285;
  mudCut.Q.value = 1.1;

  const presence = tagNode(ctx.createBiquadFilter());
  presence.type = 'peaking';
  presence.frequency.value = 2400;
  presence.Q.value = 0.9;

  const air = tagNode(ctx.createBiquadFilter());
  air.type = 'highshelf';
  air.frequency.value = 7200;

  const warmthDrive = tagNode(ctx.createWaveShaper());
  warmthDrive.curve = LINEAR_CURVE;
  warmthDrive.oversample = '2x';

  const dryGain = tagNode(ctx.createGain());
  const wetGain = tagNode(ctx.createGain());
  const convolver = tagNode(ctx.createConvolver());
  convolver.buffer = createStudioRoomImpulse(ctx);

  const compressor = tagNode(ctx.createDynamicsCompressor());
  compressor.knee.value = 14;
  compressor.attack.value = 0.008;
  compressor.release.value = 0.14;

  const makeup = tagNode(ctx.createGain());

  const limiter = tagNode(ctx.createDynamicsCompressor());
  limiter.threshold.value = -1.5;
  limiter.knee.value = 2;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.06;

  rawConnect.call(input, subTight);
  rawConnect.call(subTight, lowPunch);
  rawConnect.call(lowPunch, mudCut);
  rawConnect.call(mudCut, presence);
  rawConnect.call(presence, air);
  rawConnect.call(air, warmthDrive);

  rawConnect.call(warmthDrive, dryGain);
  rawConnect.call(warmthDrive, convolver);
  rawConnect.call(convolver, wetGain);

  rawConnect.call(dryGain, compressor);
  rawConnect.call(wetGain, compressor);

  rawConnect.call(compressor, makeup);
  rawConnect.call(makeup, limiter);
  rawConnect.call(limiter, ctx.destination);

  const chain: MasteringChain = {
    ctx,
    input,
    lowPunch,
    mudCut,
    presence,
    air,
    warmthDrive,
    dryGain,
    wetGain,
    compressor,
    limiter,
    makeup,
  };

  applyPresetToChain(chain, currentPreset);
  chainsByContext.set(ctx, chain);
  activeChains.add(chain);
  return chain;
}

function isSynthOutputNode(node: AudioNode): boolean {
  if (node instanceof GainNode) return false;
  if (typeof AudioWorkletNode !== 'undefined' && node instanceof AudioWorkletNode) return true;
  if (typeof ScriptProcessorNode !== 'undefined' && node instanceof ScriptProcessorNode) return true;
  const ctorName = node.constructor?.name ?? '';
  return ctorName === 'AudioWorkletNode' || ctorName === 'ScriptProcessorNode';
}

export function installAudioMasteringHook(): void {
  if (hookInstalled || typeof window === 'undefined' || typeof AudioNode === 'undefined') {
    return;
  }
  hookInstalled = true;

  const nativeConnect = AudioNode.prototype.connect as unknown as RawConnectFn;

  AudioNode.prototype.connect = function patchedConnect(
    this: AudioNode,
    destination: AudioNode | AudioParam,
    output?: number,
    input?: number
  ): AudioNode | void {
    const isTaggedInternal = Boolean((this as unknown as Record<string, boolean>)[MASTER_TAG]);
    const ctx = this.context;

    const isDirectToDestination =
      !isTaggedInternal &&
      ctx &&
      ctx.state !== 'closed' &&
      destination === ctx.destination &&
      isSynthOutputNode(this);

    if (isDirectToDestination) {
      try {
        const chain = getOrCreateChain(ctx, nativeConnect);
        return nativeConnect.call(this, chain.input, output ?? 0, input ?? 0) as AudioNode;
      } catch {
        // Fallback safely to direct connection if browser forbids wrapping
      }
    }

    if (destination instanceof AudioNode) {
      if (output !== undefined && input !== undefined) {
        return nativeConnect.call(this, destination, output, input) as AudioNode;
      }
      if (output !== undefined) {
        return nativeConnect.call(this, destination, output) as AudioNode;
      }
      return nativeConnect.call(this, destination) as AudioNode;
    }

    return output !== undefined
      ? nativeConnect.call(this, destination, output)
      : nativeConnect.call(this, destination);
  } as AudioNode['connect'];
}

export function getOrCreateMasteringInput(ctx: BaseAudioContext): AudioNode {
  const nativeConnect = AudioNode.prototype.connect as unknown as RawConnectFn;
  return getOrCreateChain(ctx, nativeConnect).input;
}

export function setMasteringPreset(preset: MasteringPreset): void {
  currentPreset = preset;
  for (const chain of activeChains) {
    if (chain.ctx.state !== 'closed') {
      applyPresetToChain(chain, preset);
    } else {
      activeChains.delete(chain);
    }
  }
}

export function getMasteringPreset(): MasteringPreset {
  return currentPreset;
}
