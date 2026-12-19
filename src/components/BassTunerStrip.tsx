import * as alphaTab from '@coderline/alphatab';
import { AlertCircle, CheckCircle2, Mic, MicOff, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BASS_TUNING_PRESETS,
  BassTuningPresetId,
  detectBassPitchYin,
  findNearestStringTarget,
  PitchDetectionResult,
} from '../lib/bassPitchDetector';
import { midiToNoteInfo } from '../lib/noteHelpers';

export type LiveNoteMatchStatus = 'idle' | 'listening' | 'match' | 'mismatch';

interface BassTunerStripProps {
  open: boolean;
  expectedNote: alphaTab.model.Note | null;
  isRest: boolean;
  onClose: () => void;
  onLiveMatchChange?: (status: LiveNoteMatchStatus, detectedMidi: number | null) => void;
}

function medianNumber(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function BassTunerStrip({
  open,
  expectedNote,
  isRest,
  onClose,
  onLiveMatchChange,
}: BassTunerStripProps) {
  const [isListening, setIsListening] = useState(false);
  const [permissionError, setPermissionError] = useState('');
  const [tuningPreset, setTuningPreset] = useState<BassTuningPresetId>('4-standard');
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [pitch, setPitch] = useState<PitchDetectionResult | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const freqHistoryRef = useRef<number[]>([]);
  const lastUiCommitRef = useRef<number>(0);

  const stopListening = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (ctxRef.current) {
      void ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    analyserRef.current = null;
    freqHistoryRef.current = [];
    setIsListening(false);
    setPitch(null);
    onLiveMatchChange?.('idle', null);
  }, [onLiveMatchChange]);

  const startListening = useCallback(
    async (deviceIdOverride?: string) => {
      stopListening();
      setPermissionError('');

      if (!navigator.mediaDevices?.getUserMedia) {
        setPermissionError("L'entrée micro/audio n'est pas disponible dans ce navigateur.");
        return;
      }

      try {
        const targetDeviceId = deviceIdOverride ?? selectedDeviceId;
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        };
        if (targetDeviceId) {
          audioConstraints.deviceId = { exact: targetDeviceId };
        }

        const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        streamRef.current = stream;

        // Refresh audio input list once permission is granted
        if (navigator.mediaDevices.enumerateDevices) {
          const all = await navigator.mediaDevices.enumerateDevices();
          setAudioDevices(all.filter((d) => d.kind === 'audioinput'));
        }

        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        ctxRef.current = ctx;

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = ctx.sampleRate > 55000 ? 8192 : 4096;
        analyser.smoothingTimeConstant = 0;
        source.connect(analyser);
        analyserRef.current = analyser;

        const buffer = new Float32Array(analyser.fftSize);
        setIsListening(true);

        const MIN_ANALYSIS_INTERVAL_MS = 55;
        let lastAnalysisAt = 0;

        const tick = (now: number) => {
          const currentAnalyser = analyserRef.current;
          const currentCtx = ctxRef.current;
          if (!currentAnalyser || !currentCtx) return;

          if (now - lastAnalysisAt < MIN_ANALYSIS_INTERVAL_MS) {
            rafRef.current = requestAnimationFrame(tick);
            return;
          }
          lastAnalysisAt = now;

          currentAnalyser.getFloatTimeDomainData(buffer);
          const raw = detectBassPitchYin(buffer, currentCtx.sampleRate, 0.008);

          if (raw) {
            const history = freqHistoryRef.current;
            history.push(raw.frequencyHz);
            if (history.length > 4) history.shift();

            const smoothedHz = medianNumber(history);
            const midiFloat = 69 + 12 * Math.log2(smoothedHz / 440);
            const midi = Math.round(midiFloat);
            const cents = Math.round((midiFloat - midi) * 100);

            lastUiCommitRef.current = now;
            setPitch({
              ...raw,
              frequencyHz: smoothedHz,
              midi,
              cents,
              note: midiToNoteInfo(midi),
            });
          } else if (now - lastUiCommitRef.current >= 220) {
            lastUiCommitRef.current = now;
            freqHistoryRef.current = [];
            setPitch(null);
          }

          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/denied|notallowed|permission/i.test(msg)) {
          setPermissionError(
            "Accès au microphone refusé. Autorisez l'entrée audio dans votre navigateur pour accorder votre basse."
          );
        } else {
          setPermissionError(`Impossible d'ouvrir l'entrée audio : ${msg}`);
        }
        stopListening();
      }
    },
    [selectedDeviceId, stopListening]
  );

  // Clean up mic stream when closed or unmounted
  useEffect(() => {
    if (!open && isListening) {
      stopListening();
    }
  }, [open, isListening, stopListening]);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  const expectedInfo = useMemo(() => {
    if (!expectedNote || isRest) return null;
    return midiToNoteInfo(expectedNote.realValue);
  }, [expectedNote, isRest]);

  const liveMatch = useMemo<{
    status: LiveNoteMatchStatus;
    headline: string;
    detail: string;
  }>(() => {
    if (!isListening) {
      return {
        status: 'idle',
        headline: 'Écoute inactive',
        detail: 'Activez le micro ou votre interface audio',
      };
    }
    if (!expectedInfo) {
      return {
        status: 'listening',
        headline: 'En attente de note',
        detail: 'Jouez une corde à vide pour accorder ou lancez le morceau',
      };
    }
    if (!pitch) {
      return {
        status: 'listening',
        headline: `Attendue : ${expectedInfo.fullIntl} (${expectedInfo.fullLatin})`,
        detail: 'Jouez la note sur votre basse…',
      };
    }

    const confidencePct = Math.round(pitch.confidence * 100);
    if (pitch.confidence < 0.72) {
      return {
        status: 'listening',
        headline: `Signal incertain (${confidencePct}%)`,
        detail: `Attendue : ${expectedInfo.fullIntl} (${expectedInfo.fullLatin}) · Jouez la note plus franchement`,
      };
    }

    const samePitchClass = (pitch.midi % 12 + 12) % 12 === (expectedInfo.midi % 12 + 12) % 12;
    const exactMidi = pitch.midi === expectedInfo.midi;
    if (samePitchClass) {
      return {
        status: 'match',
        headline: exactMidi ? `Note juste : ${expectedInfo.fullIntl}` : `Note juste (octave) : ${pitch.note.fullIntl}`,
        detail: `${expectedInfo.fullLatin} validée · ${pitch.frequencyHz.toFixed(1)} Hz · ${confidencePct}%`,
      };
    }

    return {
      status: 'mismatch',
      headline: `Joué : ${pitch.note.fullIntl} (${pitch.note.fullLatin})`,
      detail: `Attendue : ${expectedInfo.fullIntl} (${expectedInfo.fullLatin}) · ${confidencePct}%`,
    };
  }, [isListening, expectedInfo, pitch]);

  useEffect(() => {
    onLiveMatchChange?.(liveMatch.status, pitch?.midi ?? null);
  }, [liveMatch.status, pitch?.midi, onLiveMatchChange]);

  if (!open) return null;

  const nearestString = pitch ? findNearestStringTarget(pitch.frequencyHz, tuningPreset) : null;
  const presetStrings = BASS_TUNING_PRESETS[tuningPreset].strings;
  const clampedCents = pitch ? Math.max(-50, Math.min(50, pitch.cents)) : 0;
  const isInTune = Boolean(pitch && Math.abs(pitch.cents) <= 6);
  const tuningStateLabel = !pitch
    ? 'Jouez une corde…'
    : isInTune
    ? 'Accordé (Juste)'
    : pitch.cents < 0
    ? `Trop bas (${pitch.cents} cents)`
    : `Trop haut (+${pitch.cents} cents)`;

  return (
    <section
      aria-label="Accordeur de basse et détection en direct"
      className="rounded-xl border border-[#2b253d] bg-[#161320] p-4 text-[#ede9f5]"
    >
      {/* Barre supérieure compacte */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => (isListening ? stopListening() : void startListening())}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              isListening
                ? 'bg-[#663399] text-white hover:bg-[#7b42b5]'
                : 'border border-[#663399] bg-[#663399]/20 text-[#e3d1f7] hover:bg-[#663399]/35'
            }`}
          >
            {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            {isListening ? 'Couper le micro' : 'Activer le micro'}
          </button>

          {audioDevices.length > 1 && (
            <select
              value={selectedDeviceId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedDeviceId(nextId);
                if (isListening) {
                  void startListening(nextId);
                }
              }}
              aria-label="Source audio d'entrée"
              className="max-w-[220px] truncate rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 text-xs text-[#ede9f5]"
            >
              <option value="">Entrée audio par défaut</option>
              {audioDevices.map((dev, i) => (
                <option key={dev.deviceId || i} value={dev.deviceId}>
                  {dev.label || `Entrée audio ${i + 1}`}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-[#2b253d] bg-[#0d0b12]/80 p-1">
            {(['4-standard', '4-drop-d', '5-standard'] as BassTuningPresetId[]).map((presetId) => (
              <button
                key={presetId}
                type="button"
                onClick={() => setTuningPreset(presetId)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tuningPreset === presetId
                    ? 'bg-[#663399] text-white'
                    : 'text-[#a39bb8] hover:text-white'
                }`}
              >
                {presetId === '4-standard'
                  ? '4 cordes'
                  : presetId === '4-drop-d'
                  ? 'Drop D'
                  : '5 cordes'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              stopListening();
              onClose();
            }}
            className="rounded-lg border border-[#2b253d] p-1.5 text-[#a39bb8] hover:text-white"
            aria-label="Fermer l'accordeur"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {permissionError && (
        <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {permissionError}
        </p>
      )}

      {/* Corps en 2 zones : Accordeur de précision + Comparaison temps réel */}
      <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
        {/* Zone 1 : Accordeur chromatique basse */}
        <div className="flex flex-wrap items-center gap-4 lg:col-span-7">
          <div className="flex h-14 w-20 shrink-0 flex-col items-center justify-center rounded-lg border border-[#2b253d] bg-[#0d0b12]">
            {pitch ? (
              <>
                <span className="font-['Outfit'] text-xl font-bold leading-none text-white tabular-nums">
                  {pitch.note.fullIntl}
                </span>
                <span className="mt-0.5 text-[11px] text-[#c9a7eb]">{pitch.note.fullLatin}</span>
              </>
            ) : (
              <span className="font-mono text-sm text-[#7c7396]">—</span>
            )}
          </div>

          <div className="min-w-[200px] flex-1 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span
                className={`font-medium ${
                  !pitch
                    ? 'text-[#8f86a8]'
                    : isInTune
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }`}
              >
                {tuningStateLabel}
              </span>
              <span className="font-mono text-[#a39bb8] tabular-nums">
                {pitch
                  ? `${pitch.frequencyHz.toFixed(1)} Hz · ${Math.round(pitch.confidence * 100)}%`
                  : '30 – 450 Hz'}
              </span>
            </div>

            {/* Jauge de déviation en cents (-50 à +50) */}
            <div className="relative h-2.5 overflow-hidden rounded-full border border-[#2b253d] bg-[#0d0b12]">
              <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-[#5c5375]" />
              <div
                className={`absolute top-1/2 h-3.5 w-2.5 rounded-sm transition-[left,opacity] duration-75 ${
                  !pitch
                    ? 'opacity-0'
                    : isInTune
                    ? 'bg-emerald-400'
                    : 'bg-[#c9a7eb]'
                }`}
                style={{
                  left: `${50 + clampedCents * 0.9}%`,
                  transform: 'translate3d(-50%, -50%, 0)',
                }}
              />
            </div>

            {/* Repères cordes */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
              {presetStrings.map((str) => {
                const isClosest = nearestString?.midi === str.midi;
                return (
                  <span
                    key={str.label}
                    className={`font-mono tabular-nums ${
                      isClosest
                        ? 'font-semibold text-[#e3d1f7] underline decoration-[#663399] decoration-2 underline-offset-4'
                        : 'text-[#7c7396]'
                    }`}
                  >
                    {str.label} ({str.hz.toFixed(1)} Hz)
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {/* Zone 2 : Détection live par rapport à la partition */}
        <div className="flex items-center gap-3 border-t border-[#2b253d] pt-3 lg:col-span-5 lg:border-t-0 lg:border-l lg:pl-4 lg:pt-0">
          {liveMatch.status === 'match' ? (
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
          ) : liveMatch.status === 'mismatch' ? (
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-400" />
          ) : (
            <Mic className="h-5 w-5 shrink-0 text-[#c9a7eb]" />
          )}

          <div className="min-w-0">
            <p
              className={`text-sm font-semibold ${
                liveMatch.status === 'match'
                  ? 'text-emerald-300'
                  : liveMatch.status === 'mismatch'
                  ? 'text-amber-300'
                  : 'text-white'
              }`}
            >
              {liveMatch.headline}
            </p>
            <p className="mt-0.5 text-xs text-[#a39bb8] tabular-nums">{liveMatch.detail}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
