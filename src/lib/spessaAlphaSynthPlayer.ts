import * as alphaTab from '@coderline/alphatab';
import { WorkletSynthesizer } from 'spessasynth_lib';
import { getOrCreateMasteringInput } from './audioMastering';

type SpessaController = Parameters<WorkletSynthesizer['controllerChange']>[1];

class TypedEventEmitter implements alphaTab.IEventEmitter {
  private listeners = new Set<() => void>();

  on(value: () => void): () => void {
    this.listeners.add(value);
    return () => {
      this.listeners.delete(value);
    };
  }

  off(value: () => void): void {
    this.listeners.delete(value);
  }

  trigger(): void {
    for (const cb of [...this.listeners]) {
      cb();
    }
  }
}

class TypedEventEmitterOfT<T> implements alphaTab.IEventEmitterOfT<T> {
  private listeners = new Set<(arg: T) => void>();

  on(value: (arg: T) => void): () => void {
    this.listeners.add(value);
    return () => {
      this.listeners.delete(value);
    };
  }

  off(value: (arg: T) => void): void {
    this.listeners.delete(value);
  }

  trigger(arg: T): void {
    for (const cb of [...this.listeners]) {
      cb(arg);
    }
  }
}

class DummySynthOutput implements alphaTab.synth.ISynthOutput {
  sampleRate = 44100;
  readonly ready = new TypedEventEmitter();
  readonly samplesPlayed = new TypedEventEmitterOfT<number>();
  readonly sampleRequest = new TypedEventEmitter();

  open(): void {
    this.ready.trigger();
  }
  destroy(): void {}
  play(): void {}
  pause(): void {}
  addSamples(): void {}
  resetSamples(): void {}
  activate(): void {}
  async enumerateOutputDevices(): Promise<alphaTab.synth.ISynthOutputDevice[]> {
    return [];
  }
  async setOutputDevice(): Promise<void> {}
  async getOutputDevice(): Promise<alphaTab.synth.ISynthOutputDevice | null> {
    return null;
  }
}

interface ScheduledEvent {
  raw: alphaTab.midi.MidiEvent;
  tick: number;
  timeMs: number;
  type: alphaTab.midi.MidiEventType;
}

interface TempoSegment {
  tick: number;
  timeMs: number;
  bpm: number;
}

const CHANNEL_COUNT = 32;
const LOOKAHEAD_SEC = 0.032;
const SCHEDULER_INTERVAL_MS = 12;

const RAPID_ROLL_DRUM_KEYS = new Set([
  42, // Closed Hi-Hat
  44, // Pedal Hi-Hat
  46, // Open Hi-Hat
  51, // Ride 1
  53, // Ride Bell
  55, // Splash
  57, // Crash 2
  59, // Ride 2
  69, // Cabasa
  70, // Maracas
  73, // Short Guiro
  74, // Long Guiro
  82, // Shaker
]);

export class SpessaAlphaSynthPlayer implements alphaTab.synth.IAlphaSynth {
  readonly output: alphaTab.synth.ISynthOutput = new DummySynthOutput();

  readonly ready = new TypedEventEmitter();
  readonly readyForPlayback = new TypedEventEmitter();
  readonly finished = new TypedEventEmitter();
  readonly soundFontLoaded = new TypedEventEmitter();
  readonly soundFontLoadFailed = new TypedEventEmitterOfT<Error>();
  readonly midiLoaded = new TypedEventEmitterOfT<alphaTab.synth.PositionChangedEventArgs>();
  readonly midiLoadFailed = new TypedEventEmitterOfT<Error>();
  readonly stateChanged = new TypedEventEmitterOfT<alphaTab.synth.PlayerStateChangedEventArgs>();
  readonly positionChanged = new TypedEventEmitterOfT<alphaTab.synth.PositionChangedEventArgs>();
  readonly midiEventsPlayed = new TypedEventEmitterOfT<alphaTab.synth.MidiEventsPlayedEventArgs>();
  readonly playbackRangeChanged =
    new TypedEventEmitterOfT<alphaTab.synth.PlaybackRangeChangedEventArgs>();

  private readonly baseUrl: string;
  private ctx: AudioContext | null = null;
  private synth: WorkletSynthesizer | null = null;
  private initFailed = false;
  private destroyed = false;

  private _isReady = false;
  private _soundFontLoaded = false;
  private _midiLoaded = false;
  private _state: alphaTab.synth.PlayerState = alphaTab.synth.PlayerState.Paused;
  private _logLevel: alphaTab.LogLevel = alphaTab.LogLevel.Warning;
  private _masterVolume = 0.9;
  private _metronomeVolume = 0;
  private _countInVolume = 0;
  private _playbackSpeed = 1;
  private _isLooping = false;
  private _playbackRange: alphaTab.synth.PlaybackRange | null = null;
  private _midiEventsPlayedFilter: alphaTab.midi.MidiEventType[] = [];

  private events: ScheduledEvent[] = [];
  private tempoSegments: TempoSegment[] = [{ tick: 0, timeMs: 0, bpm: 120 }];
  private syncPoints: alphaTab.synth.BackingTrackSyncPoint[] = [];
  private division = 960;
  private endTick = 0;
  private endTimeMs = 0;
  private _loadedMidiInfo: alphaTab.synth.PositionChangedEventArgs | undefined = undefined;
  private _currentPosition = new alphaTab.synth.PositionChangedEventArgs(0, 0, 0, 0, false, 120, 120);

  private anchorSongMs = 0;
  private anchorAudioSec = 0;
  private nextEventIndex = 0;
  private schedulerTimer: number | null = null;
  private rafId: number | null = null;

  private channelVolumes = new Map<number, number>();
  private channelMutes = new Map<number, boolean>();
  private channelSolos = new Map<number, boolean>();
  private channelTranspose = new Map<number, number>();
  private baseTranspose = new Map<number, number>();
  private channelPrograms = new Map<number, number>();
  private activeChannelsWithAcousticGuitar = new Set<number>();

  private lastDrumHitAudioTime = new Map<number, number>();
  private drumRollStreak = new Map<number, number>();
  private pendingSoundFont: { data: Uint8Array; append: boolean } | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
    void this.initializeEngine();
  }

  private async initializeEngine(): Promise<void> {
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      this.ctx = ctx;

      const processorUrl = `${this.baseUrl}spessasynth_processor.min.js`;
      await ctx.audioWorklet.addModule(processorUrl);
      if (this.destroyed) {
        await ctx.close().catch(() => {});
        return;
      }

      const synth = new WorkletSynthesizer(ctx, {
        eventsEnabled: true,
        convolverMode: false,
      });
      this.synth = synth;

      const masteringInput = getOrCreateMasteringInput(ctx);
      synth.connect(masteringInput);

      await Promise.race([
        synth.isReady,
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('AudioWorklet init timeout')), 8000)
        ),
      ]);
      if (this.destroyed) {
        synth.destroy();
        await ctx.close().catch(() => {});
        return;
      }

      const channelsNeeded = Math.max(0, CHANNEL_COUNT - synth.midiChannels.length);
      for (let i = 0; i < channelsNeeded; i++) {
        synth.addNewChannel();
      }

      const channelDeadline = performance.now() + 500;
      while (synth.midiChannels.length < CHANNEL_COUNT && performance.now() < channelDeadline) {
        await new Promise((r) => window.setTimeout(r, 15));
      }

      for (let ch = 0; ch < synth.midiChannels.length; ch++) {
        synth.midiChannels[ch].setDrums(ch === 9);
      }

      synth.setSystemParameter('effectsEnabled', true);
      synth.setSystemParameter('reverbGain', 0.65);
      synth.setSystemParameter('chorusGain', 0.55);
      synth.setSystemParameter('gain', this._masterVolume * 1.15);

      this._isReady = true;
      this.ready.trigger();

      if (this.pendingSoundFont) {
        const queued = this.pendingSoundFont;
        this.pendingSoundFont = null;
        await this.loadSoundFontAsync(queued.data, queued.append);
      }
    } catch (err) {
      this.initFailed = true;
      this.pendingSoundFont = null;
      const msg = err instanceof Error ? err.message : String(err);
      this.soundFontLoadFailed.trigger(new Error(`SoundFont initialization failed: ${msg}`));
    }
  }

  get isReady(): boolean {
    return this._isReady;
  }

  get isReadyForPlayback(): boolean {
    return this._isReady && this._soundFontLoaded && this._midiLoaded;
  }

  get state(): alphaTab.synth.PlayerState {
    return this._state;
  }

  get logLevel(): alphaTab.LogLevel {
    return this._logLevel;
  }

  set logLevel(value: alphaTab.LogLevel) {
    this._logLevel = value;
  }

  get masterVolume(): number {
    return this._masterVolume;
  }

  set masterVolume(value: number) {
    this._masterVolume = Math.max(0, Math.min(3, value));
    this.synth?.setSystemParameter('gain', this._masterVolume * 1.15);
  }

  get metronomeVolume(): number {
    return this._metronomeVolume;
  }

  set metronomeVolume(value: number) {
    this._metronomeVolume = Math.max(0, Math.min(3, value));
  }

  get countInVolume(): number {
    return this._countInVolume;
  }

  set countInVolume(value: number) {
    this._countInVolume = Math.max(0, Math.min(3, value));
  }

  get midiEventsPlayedFilter(): alphaTab.midi.MidiEventType[] {
    return this._midiEventsPlayedFilter;
  }

  set midiEventsPlayedFilter(value: alphaTab.midi.MidiEventType[]) {
    this._midiEventsPlayedFilter = value;
  }

  get playbackSpeed(): number {
    return this._playbackSpeed;
  }

  set playbackSpeed(value: number) {
    const clamped = Math.max(0.125, Math.min(8, value));
    if (Math.abs(clamped - this._playbackSpeed) < 0.0001) return;

    if (this._state === alphaTab.synth.PlayerState.Playing && this.ctx) {
      const nowSongMs = this.getLiveSongMs();
      this._playbackSpeed = clamped;
      this.anchorSongMs = nowSongMs;
      this.anchorAudioSec = this.ctx.currentTime;
      this.synth?.stopAll(false);
      this.nextEventIndex = this.findEventIndexForTime(nowSongMs);
      this.primeChannelControllersAt(this.nextEventIndex, this.ctx.currentTime);
      this.emitPosition(nowSongMs, false);
    } else {
      this._playbackSpeed = clamped;
      this.emitPosition(this.anchorSongMs, false);
    }
  }

  get loadedMidiInfo(): alphaTab.synth.PositionChangedEventArgs | undefined {
    return this._loadedMidiInfo;
  }

  get currentPosition(): alphaTab.synth.PositionChangedEventArgs {
    return this._currentPosition;
  }

  get tickPosition(): number {
    return this._currentPosition.currentTick;
  }

  set tickPosition(value: number) {
    const ms = this.tickToTimeMs(Math.max(0, value));
    this.seekToSongMs(ms, true);
  }

  get timePosition(): number {
    return this._currentPosition.currentTime;
  }

  set timePosition(value: number) {
    const unscaledMs = Math.max(0, value) * this._playbackSpeed;
    this.seekToSongMs(unscaledMs, true);
  }

  get isLooping(): boolean {
    return this._isLooping;
  }

  set isLooping(value: boolean) {
    this._isLooping = value;
  }

  get playbackRange(): alphaTab.synth.PlaybackRange | null {
    return this._playbackRange;
  }

  set playbackRange(value: alphaTab.synth.PlaybackRange | null) {
    if (value) {
      const normalized = new alphaTab.synth.PlaybackRange();
      normalized.startTick = Math.max(0, value.startTick);
      normalized.endTick = Math.max(normalized.startTick, value.endTick);
      this._playbackRange = normalized;
      this.playbackRangeChanged.trigger(new alphaTab.synth.PlaybackRangeChangedEventArgs(normalized));
    } else {
      this._playbackRange = null;
      this.playbackRangeChanged.trigger(new alphaTab.synth.PlaybackRangeChangedEventArgs(null));
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.stopLoops();
    try {
      this.synth?.stopAll(true);
      this.synth?.destroy();
    } catch {
      // Ignore cleanup errors
    }
    this.synth = null;
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }

  loadSoundFont(data: Uint8Array, append: boolean): void {
    if (this.initFailed) {
      this.soundFontLoadFailed.trigger(new Error('AudioWorklet initialization failed'));
      return;
    }
    if (!this._isReady) {
      this.pendingSoundFont = { data, append };
      return;
    }
    void this.loadSoundFontAsync(data, append);
  }

  private async loadSoundFontAsync(data: Uint8Array, append: boolean): Promise<void> {
    const synth = this.synth;
    if (!synth || this.destroyed) return;

    try {
      const bufferCopy = data.buffer.slice(
        data.byteOffset,
        data.byteOffset + data.byteLength
      ) as ArrayBuffer;

      if (!append) {
        const existingIds = [...synth.soundBankManager.priorityOrder];
        await synth.soundBankManager.addSoundBank(bufferCopy, 'main');
        for (const id of existingIds) {
          if (id !== 'main') {
            await synth.soundBankManager.deleteSoundBank(id).catch(() => {});
          }
        }
      } else {
        await synth.soundBankManager.addSoundBank(bufferCopy, `extra_${Date.now()}`);
      }

      await synth.isReady;
      if (this.destroyed) return;

      this._soundFontLoaded = true;
      this.soundFontLoaded.trigger();
      if (this._midiLoaded) {
        this.readyForPlayback.trigger();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.soundFontLoadFailed.trigger(new Error(`SoundFont error: ${msg}`));
    }
  }

  resetSoundFonts(): void {
    this._soundFontLoaded = false;
    this.stop();
  }

  loadMidiFile(midi: alphaTab.midi.MidiFile): void {
    this.pauseInternal(false);
    try {
      this.division = Math.max(1, midi.division || 960);
      this.tempoSegments = [{ tick: 0, timeMs: 0, bpm: 120 }];
      this.events = [];
      this.channelPrograms.clear();
      this.activeChannelsWithAcousticGuitar.clear();
      this.lastDrumHitAudioTime.clear();
      this.drumRollStreak.clear();

      const sortedRaw = [...midi.events].sort((a, b) => a.tick - b.tick);
      let bpm = 120;
      let prevTick = 0;
      let accMs = 0;
      let lastTick = 0;

      for (const ev of sortedRaw) {
        const deltaTick = Math.max(0, ev.tick - prevTick);
        accMs += deltaTick * (60000 / (bpm * this.division));
        prevTick = ev.tick;
        lastTick = Math.max(lastTick, ev.tick);

        this.events.push({
          raw: ev,
          tick: ev.tick,
          timeMs: accMs,
          type: ev.type,
        });

        if (ev.type === alphaTab.midi.MidiEventType.TempoChange) {
          const tempoEv = ev as alphaTab.midi.TempoChangeEvent;
          const nextBpm = Math.max(10, Math.min(400, tempoEv.beatsPerMinute || 120));
          bpm = nextBpm;
          this.tempoSegments.push({ tick: ev.tick, timeMs: accMs, bpm: nextBpm });
        }
      }

      this.endTick = lastTick;
      this.endTimeMs = accMs;
      this.anchorSongMs = 0;
      this.nextEventIndex = 0;

      const initialBpm = this.tempoSegments[0]?.bpm ?? 120;
      const loadedArgs = new alphaTab.synth.PositionChangedEventArgs(
        0,
        this.endTimeMs / this._playbackSpeed,
        0,
        this.endTick,
        false,
        initialBpm,
        initialBpm * this._playbackSpeed
      );
      this._loadedMidiInfo = loadedArgs;
      this._currentPosition = loadedArgs;
      this._midiLoaded = true;

      if (this.synth) {
        this.synth.stopAll(true);
        this.primeChannelControllersAt(0, this.ctx?.currentTime ?? 0);
        this.applyAllChannelMixStates();
      }

      this.midiLoaded.trigger(loadedArgs);
      if (this._soundFontLoaded) {
        this.readyForPlayback.trigger();
      }
    } catch (err) {
      this.midiLoadFailed.trigger(err instanceof Error ? err : new Error(String(err)));
    }
  }

  loadBackingTrack(): void {}

  updateSyncPoints(syncPoints: alphaTab.synth.BackingTrackSyncPoint[]): void {
    this.syncPoints = syncPoints;
  }

  applyTranspositionPitches(transpositionPitches: Map<number, number>): void {
    this.baseTranspose.clear();
    transpositionPitches.forEach((semitones, ch) => {
      this.baseTranspose.set(ch, semitones);
    });
    this.applyAllChannelMixStates();
  }

  setChannelTranspositionPitch(channel: number, semitones: number): void {
    this.channelTranspose.set(channel, semitones);
    this.applyChannelMixState(channel);
  }

  setChannelMute(channel: number, mute: boolean): void {
    this.channelMutes.set(channel, mute);
    this.applyAllChannelMixStates();
  }

  setChannelSolo(channel: number, solo: boolean): void {
    this.channelSolos.set(channel, solo);
    this.applyAllChannelMixStates();
  }

  setChannelVolume(channel: number, volume: number): void {
    this.channelVolumes.set(channel, Math.max(0, Math.min(2, volume)));
    this.applyChannelMixState(channel);
  }

  resetChannelStates(): void {
    this.channelMutes.clear();
    this.channelSolos.clear();
    this.channelVolumes.clear();
    this.channelTranspose.clear();
    this.applyAllChannelMixStates();
  }

  private applyAllChannelMixStates(): void {
    const synth = this.synth;
    if (!synth) return;
    for (let ch = 0; ch < synth.midiChannels.length; ch++) {
      this.applyChannelMixState(ch);
    }
  }

  private applyChannelMixState(ch: number): void {
    const synth = this.synth;
    if (!synth || !synth.midiChannels[ch]) return;
    const isAnySolo = [...this.channelSolos.values()].some(Boolean);
    const muted = Boolean(this.channelMutes.get(ch)) || (isAnySolo && !this.channelSolos.get(ch));
    const vol = this.channelVolumes.get(ch) ?? 1;
    const shift = (this.baseTranspose.get(ch) ?? 0) + (this.channelTranspose.get(ch) ?? 0);

    synth.midiChannels[ch].setSystemParameter('isMuted', muted);
    synth.midiChannels[ch].setSystemParameter('gain', vol);
    synth.midiChannels[ch].setSystemParameter('keyShift', Math.round(shift));
  }

  play(): boolean {
    if (!this.isReadyForPlayback || !this.ctx || !this.synth) return false;
    if (this._state === alphaTab.synth.PlayerState.Playing) return true;

    void this.ctx.resume();

    // Clamp to playbackRange start if outside
    const rangeStartMs = this._playbackRange
      ? this.tickToTimeMs(this._playbackRange.startTick)
      : 0;
    const rangeEndMs = this._playbackRange
      ? this.tickToTimeMs(this._playbackRange.endTick)
      : this.endTimeMs;

    if (this.anchorSongMs < rangeStartMs || this.anchorSongMs >= rangeEndMs - 5) {
      this.anchorSongMs = rangeStartMs;
    }

    this.nextEventIndex = this.findEventIndexForTime(this.anchorSongMs);
    this.anchorAudioSec = this.ctx.currentTime;
    this.primeChannelControllersAt(this.nextEventIndex, this.anchorAudioSec);
    this.applyAllChannelMixStates();

    this._state = alphaTab.synth.PlayerState.Playing;
    this.stateChanged.trigger(
      new alphaTab.synth.PlayerStateChangedEventArgs(alphaTab.synth.PlayerState.Playing, false)
    );
    this.startLoops();
    return true;
  }

  pause(): void {
    this.pauseInternal(false);
  }

  playPause(): void {
    if (this._state === alphaTab.synth.PlayerState.Playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  stop(): void {
    this.pauseInternal(true);
    const startTick = this._playbackRange ? this._playbackRange.startTick : 0;
    this.anchorSongMs = this.tickToTimeMs(startTick);
    this.nextEventIndex = this.findEventIndexForTime(this.anchorSongMs);
    this.emitPosition(this.anchorSongMs, true);
  }

  playOneTimeMidiFile(midi: alphaTab.midi.MidiFile): void {
    if (!this.ctx || !this.synth || !this._soundFontLoaded) return;
    if (this._state === alphaTab.synth.PlayerState.Playing) {
      this.pause();
    }
    void this.ctx.resume();

    const now = this.ctx.currentTime;
    const div = Math.max(1, midi.division || 960);
    let bpm = 120;
    let prevTick = 0;
    let accSec = 0;
    const sorted = [...midi.events].sort((a, b) => a.tick - b.tick);

    for (const ev of sorted) {
      const dt = Math.max(0, ev.tick - prevTick);
      accSec += (dt * 60) / (bpm * div);
      prevTick = ev.tick;
      if (ev.type === alphaTab.midi.MidiEventType.TempoChange) {
        bpm = Math.max(10, (ev as alphaTab.midi.TempoChangeEvent).beatsPerMinute || 120);
        continue;
      }
      this.dispatchMidiEvent(ev, now + accSec);
    }
  }

  private pauseInternal(stopped: boolean): void {
    if (this._state === alphaTab.synth.PlayerState.Playing) {
      this.anchorSongMs = this.getLiveSongMs();
    }
    this.stopLoops();
    this.synth?.stopAll(stopped);
    if (this._state !== alphaTab.synth.PlayerState.Paused || stopped) {
      this._state = alphaTab.synth.PlayerState.Paused;
      this.stateChanged.trigger(
        new alphaTab.synth.PlayerStateChangedEventArgs(alphaTab.synth.PlayerState.Paused, stopped)
      );
    }
  }

  private seekToSongMs(songMs: number, isSeek: boolean): void {
    const rangeStartMs = this._playbackRange
      ? this.tickToTimeMs(this._playbackRange.startTick)
      : 0;
    const rangeEndMs = this._playbackRange
      ? this.tickToTimeMs(this._playbackRange.endTick)
      : this.endTimeMs;

    const clamped = Math.max(rangeStartMs, Math.min(rangeEndMs, songMs));
    this.anchorSongMs = clamped;
    this.nextEventIndex = this.findEventIndexForTime(clamped);
    this.lastDrumHitAudioTime.clear();
    this.drumRollStreak.clear();

    if (this.ctx) {
      this.anchorAudioSec = this.ctx.currentTime;
      if (this.synth) {
        this.synth.stopAll(true);
        this.primeChannelControllersAt(this.nextEventIndex, this.ctx.currentTime);
        this.applyAllChannelMixStates();
      }
    }
    this.emitPosition(clamped, isSeek);
  }

  private startLoops(): void {
    this.stopLoops();
    this.runSchedulerTick();
    this.schedulerTimer = window.setInterval(() => this.runSchedulerTick(), SCHEDULER_INTERVAL_MS);

    const rafStep = () => {
      if (this._state !== alphaTab.synth.PlayerState.Playing) return;
      this.emitPosition(this.getLiveSongMs(), false);
      this.rafId = window.requestAnimationFrame(rafStep);
    };
    this.rafId = window.requestAnimationFrame(rafStep);
  }

  private stopLoops(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private getLiveSongMs(): number {
    if (this._state !== alphaTab.synth.PlayerState.Playing || !this.ctx) {
      return this.anchorSongMs;
    }
    const elapsedSec = Math.max(0, this.ctx.currentTime - this.anchorAudioSec);
    return this.anchorSongMs + elapsedSec * 1000 * this._playbackSpeed;
  }

  private runSchedulerTick(): void {
    if (this._state !== alphaTab.synth.PlayerState.Playing || !this.ctx || !this.synth) return;

    const nowSec = this.ctx.currentTime;
    const liveSongMs = this.getLiveSongMs();
    const horizonSongMs = liveSongMs + LOOKAHEAD_SEC * 1000 * this._playbackSpeed;

    const rangeStartMs = this._playbackRange
      ? this.tickToTimeMs(this._playbackRange.startTick)
      : 0;
    const rangeEndMs = this._playbackRange
      ? this.tickToTimeMs(this._playbackRange.endTick)
      : this.endTimeMs;

    const playedFilter = this._midiEventsPlayedFilter;
    const playedForNotify: alphaTab.midi.MidiEvent[] = [];

    while (this.nextEventIndex < this.events.length) {
      const ev = this.events[this.nextEventIndex];
      if (ev.timeMs > horizonSongMs || ev.timeMs > rangeEndMs) {
        break;
      }
      const eventAudioSec = Math.max(
        nowSec,
        this.anchorAudioSec + (ev.timeMs - this.anchorSongMs) / (1000 * this._playbackSpeed)
      );
      this.dispatchMidiEvent(ev.raw, eventAudioSec);

      if (playedFilter.length > 0 && playedFilter.includes(ev.type)) {
        playedForNotify.push(ev.raw);
      }
      this.nextEventIndex++;
    }

    if (playedForNotify.length > 0) {
      this.midiEventsPlayed.trigger(new alphaTab.synth.MidiEventsPlayedEventArgs(playedForNotify));
    }

    // Check end of range / end of song
    if (liveSongMs >= rangeEndMs) {
      if (this._isLooping) {
        this.synth.stopAll(false);
        this.anchorSongMs = rangeStartMs;
        this.anchorAudioSec = nowSec;
        this.nextEventIndex = this.findEventIndexForTime(rangeStartMs);
        this.lastDrumHitAudioTime.clear();
        this.drumRollStreak.clear();
        this.primeChannelControllersAt(this.nextEventIndex, nowSec);
        this.applyAllChannelMixStates();
        this.emitPosition(rangeStartMs, false);
      } else {
        this.pauseInternal(true);
        this.anchorSongMs = rangeStartMs;
        this.nextEventIndex = this.findEventIndexForTime(rangeStartMs);
        this.emitPosition(rangeStartMs, false);
        this.finished.trigger();
      }
    }
  }

  private primeChannelControllersAt(upToEventIndex: number, audioSec: number): void {
    const synth = this.synth;
    if (!synth) return;

    this.channelPrograms.clear();
    this.activeChannelsWithAcousticGuitar.clear();

    const latestProg = new Map<number, number>();
    const latestCC = new Map<string, { ch: number; cc: number; val: number }>();
    const latestBend = new Map<number, number>();

    for (let i = 0; i < upToEventIndex && i < this.events.length; i++) {
      const ev = this.events[i].raw;
      if (ev.type === alphaTab.midi.MidiEventType.ProgramChange) {
        const p = ev as alphaTab.midi.ProgramChangeEvent;
        latestProg.set(p.channel, p.program);
      } else if (ev.type === alphaTab.midi.MidiEventType.ControlChange) {
        const c = ev as alphaTab.midi.ControlChangeEvent;
        latestCC.set(`${c.channel}:${c.controller}`, {
          ch: c.channel,
          cc: c.controller,
          val: c.value,
        });
      } else if (ev.type === alphaTab.midi.MidiEventType.PitchBend) {
        const b = ev as alphaTab.midi.PitchBendEvent;
        latestBend.set(b.channel, b.value);
      }
    }

    // Ensure channel 0..end programs & effects defaults are seeded from tick 0 too if upToEventIndex === 0
    if (upToEventIndex === 0) {
      for (const ev of this.events) {
        if (ev.tick > 0) break;
        if (ev.type === alphaTab.midi.MidiEventType.ProgramChange) {
          const p = ev.raw as alphaTab.midi.ProgramChangeEvent;
          latestProg.set(p.channel, p.program);
        } else if (ev.type === alphaTab.midi.MidiEventType.ControlChange) {
          const c = ev.raw as alphaTab.midi.ControlChangeEvent;
          latestCC.set(`${c.channel}:${c.controller}`, {
            ch: c.channel,
            cc: c.controller,
            val: c.value,
          });
        }
      }
    }

    latestProg.forEach((prog, ch) => {
      this.applyProgramAndToneDefaults(ch, prog, audioSec);
    });
    latestCC.forEach(({ ch, cc, val }) => {
      if (ch < synth.midiChannels.length) {
        synth.controllerChange(ch, cc as SpessaController, val, { time: audioSec });
      }
    });
    latestBend.forEach((val, ch) => {
      if (ch < synth.midiChannels.length) {
        synth.pitchWheel(ch, val, { time: audioSec });
      }
    });
  }

  private applyProgramAndToneDefaults(ch: number, prog: number, audioSec: number): void {
    const synth = this.synth;
    if (!synth || ch >= synth.midiChannels.length) return;

    this.channelPrograms.set(ch, prog);
    const opts = { time: audioSec };

    if (ch === 9) {
      synth.controllerChange(ch, 91 as SpessaController, 22, opts); // subtle drum room reverb
      synth.controllerChange(ch, 93 as SpessaController, 0, opts); // zero chorus on drums
      return;
    }

    synth.programChange(ch, prog, opts);

    if (prog === 24 || prog === 25) {
      // Acoustic Guitar (Nylon / Steel): add natural wooden room, gentle attack rounding & stereo chorus
      const isSecondAcousticLayer =
        this.activeChannelsWithAcousticGuitar.size > 0 &&
        !this.activeChannelsWithAcousticGuitar.has(ch);
      this.activeChannelsWithAcousticGuitar.add(ch);

      synth.controllerChange(ch, 91 as SpessaController, 42, opts); // Reverb
      synth.controllerChange(ch, 93 as SpessaController, isSecondAcousticLayer ? 48 : 26, opts); // Chorus
      synth.controllerChange(ch, 74 as SpessaController, isSecondAcousticLayer ? 48 : 54, opts); // Warm filter cutoff
      synth.controllerChange(ch, 73 as SpessaController, 66, opts); // Smooth pluck attack (+2 ticks vs 64)
    } else if (prog >= 26 && prog <= 31) {
      // Electric Guitars
      synth.controllerChange(ch, 91 as SpessaController, 34, opts);
      synth.controllerChange(ch, 93 as SpessaController, prog === 27 ? 30 : 12, opts);
      synth.controllerChange(ch, 74 as SpessaController, 62, opts);
      synth.controllerChange(ch, 73 as SpessaController, 64, opts);
    } else if (prog >= 32 && prog <= 39) {
      // Basses: tight, minimal reverb, dry & present
      synth.controllerChange(ch, 91 as SpessaController, 8, opts);
      synth.controllerChange(ch, 93 as SpessaController, 0, opts);
      synth.controllerChange(ch, 74 as SpessaController, 64, opts);
      synth.controllerChange(ch, 73 as SpessaController, 64, opts);
    } else {
      // Keys, Vocals, Strings
      synth.controllerChange(ch, 91 as SpessaController, 42, opts);
      synth.controllerChange(ch, 93 as SpessaController, 20, opts);
      synth.controllerChange(ch, 74 as SpessaController, 64, opts);
    }
  }

  private dispatchMidiEvent(ev: alphaTab.midi.MidiEvent, audioSec: number): void {
    const synth = this.synth;
    if (!synth) return;
    const opts = { time: audioSec };

    switch (ev.type) {
      case alphaTab.midi.MidiEventType.ProgramChange: {
        const p = ev as alphaTab.midi.ProgramChangeEvent;
        this.applyProgramAndToneDefaults(p.channel, p.program, audioSec);
        break;
      }
      case alphaTab.midi.MidiEventType.ControlChange: {
        const c = ev as alphaTab.midi.ControlChangeEvent;
        if (c.channel < synth.midiChannels.length) {
          synth.controllerChange(c.channel, c.controller as SpessaController, c.value, opts);
        }
        break;
      }
      case alphaTab.midi.MidiEventType.PitchBend: {
        const b = ev as alphaTab.midi.PitchBendEvent;
        if (b.channel < synth.midiChannels.length) {
          synth.pitchWheel(b.channel, b.value, opts);
        }
        break;
      }
      case alphaTab.midi.MidiEventType.NoteOn: {
        const n = ev as alphaTab.midi.NoteOnEvent;
        if (n.channel >= synth.midiChannels.length) break;

        let velocity = Math.max(0, Math.min(127, n.noteVelocity));
        if (n.channel === 9 && velocity > 0 && RAPID_ROLL_DRUM_KEYS.has(n.noteKey)) {
          const prevTime = this.lastDrumHitAudioTime.get(n.noteKey);
          if (prevTime !== undefined && audioSec - prevTime < 0.095) {
            const streak = (this.drumRollStreak.get(n.noteKey) ?? 0) + 1;
            this.drumRollStreak.set(n.noteKey, streak);
            // Cut previous tail before re-triggering rapid shaker/hi-hat roll
            synth.noteOff(9, n.noteKey, { time: Math.max(this.ctx?.currentTime ?? 0, audioSec - 0.002) });
            velocity = Math.max(18, Math.round(velocity * (streak % 2 === 1 ? 0.56 : 0.74)));
          } else {
            this.drumRollStreak.set(n.noteKey, 0);
          }
          this.lastDrumHitAudioTime.set(n.noteKey, audioSec);
        }

        if (velocity === 0) {
          synth.noteOff(n.channel, n.noteKey, opts);
        } else {
          synth.noteOn(n.channel, n.noteKey, velocity, opts);
        }
        break;
      }
      case alphaTab.midi.MidiEventType.NoteOff: {
        const n = ev as alphaTab.midi.NoteOffEvent;
        if (n.channel < synth.midiChannels.length) {
          synth.noteOff(n.channel, n.noteKey, opts);
        }
        break;
      }
      default:
        break;
    }
  }

  private emitPosition(songMs: number, isSeek: boolean): void {
    const tick = this.timeMsToTick(songMs);
    const bpm = this.getBpmAtTime(songMs);
    const args = new alphaTab.synth.PositionChangedEventArgs(
      songMs / this._playbackSpeed,
      this.endTimeMs / this._playbackSpeed,
      tick,
      this.endTick,
      isSeek,
      bpm,
      bpm * this._playbackSpeed
    );
    this._currentPosition = args;
    this.positionChanged.trigger(args);
  }

  private findEventIndexForTime(songMs: number): number {
    let low = 0;
    let high = this.events.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.events[mid].timeMs < songMs) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return low;
  }

  private tickToTimeMs(tick: number): number {
    if (tick <= 0 || this.tempoSegments.length === 0) return 0;
    let low = 0;
    let high = this.tempoSegments.length - 1;
    let idx = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (this.tempoSegments[mid].tick <= tick) {
        idx = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    const seg = this.tempoSegments[idx];
    return seg.timeMs + (tick - seg.tick) * (60000 / (seg.bpm * this.division));
  }

  private timeMsToTick(songMs: number): number {
    if (songMs <= 0 || this.tempoSegments.length === 0) return 0;
    let low = 0;
    let high = this.tempoSegments.length - 1;
    let idx = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (this.tempoSegments[mid].timeMs <= songMs) {
        idx = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    const seg = this.tempoSegments[idx];
    return Math.round(seg.tick + (songMs - seg.timeMs) / (60000 / (seg.bpm * this.division)));
  }

  private getBpmAtTime(songMs: number): number {
    let bpm = this.tempoSegments[0]?.bpm ?? 120;
    for (const seg of this.tempoSegments) {
      if (seg.timeMs <= songMs) bpm = seg.bpm;
      else break;
    }
    return bpm;
  }
}
