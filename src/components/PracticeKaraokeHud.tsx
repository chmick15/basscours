import * as alphaTab from '@coderline/alphatab';
import {
  ChevronDown,
  ChevronUp,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { computeBassFingering } from '../lib/bassFingering';
import {
  ClickKind,
  METRONOME_SOUND_OPTIONS,
  METRONOME_SUBDIVISION_OPTIONS,
  MetronomeConfig,
  MetronomeSound,
  MetronomeSubdivision,
} from '../lib/customMetronome';
import {
  describeDrumMidi,
  DRUM_KIT_PIECES,
  DrumPieceDescription,
  InstrumentRole,
} from '../lib/instrumentAdapter';
import {
  describeBeatRhythm,
  formatTimeMs,
  getShortStringName,
  getStringLabel,
  midiToNoteInfo,
} from '../lib/noteHelpers';
import type { LiveNoteMatchStatus } from './BassTunerStrip';

export interface ActiveBeatSnapshot {
  beat: alphaTab.model.Beat | null;
  nextBeat: alphaTab.model.Beat | null;
  barIndex: number;
  totalBars: number;
  beatInBar: number;
  beatsPerBar: number;
  beatProgress: number;
  currentMs: number;
  endMs: number;
  tempoBpm: number;
}

export interface SpeedTrainerConfig {
  enabled: boolean;
  startBpm: number;
  goalBpm: number;
  stepBpm: number;
  loopsPerStep: number;
  currentLoopPass: number;
}

interface PracticeKaraokeHudProps {
  focusTrack: alphaTab.model.Track | null;
  focusRole?: InstrumentRole;
  snapshot: ActiveBeatSnapshot;
  baseTempoBpm: number;
  targetBpm: number;
  onTargetBpmChange: (bpm: number) => void;
  metronomeOn: boolean;
  onToggleMetronome: () => void;
  metronomeConfig: MetronomeConfig;
  onUpdateMetronomeConfig: (patch: Partial<MetronomeConfig>) => void;
  onPreviewMetronomeClick: (kind?: ClickKind) => void;
  countInOn: boolean;
  onToggleCountIn: () => void;
  isLooping: boolean;
  hasRange: boolean;
  onToggleLoop: () => void;
  onLoopCurrentBar: () => void;
  onClearLoop: () => void;
  speedTrainer: SpeedTrainerConfig;
  onToggleSpeedTrainer: () => void;
  onUpdateSpeedTrainer: (patch: Partial<SpeedTrainerConfig>) => void;
  onResetSpeedTrainer: () => void;
  showFretboard: boolean;
  onToggleFretboard: () => void;
  liveMatchStatus?: LiveNoteMatchStatus;
  onPreviewMidi?: (midi: number) => void;
}

function findNextPlayableBeat(startBeat: alphaTab.model.Beat | null): alphaTab.model.Beat | null {
  let cursor = startBeat?.nextBeat ?? null;
  let guard = 0;
  while (cursor && guard < 32) {
    if (!cursor.isRest && cursor.notes.length > 0) {
      return cursor;
    }
    cursor = cursor.nextBeat;
    guard++;
  }
  return null;
}

function extractDrumPieces(
  track: alphaTab.model.Track | null,
  notes: alphaTab.model.Note[]
): DrumPieceDescription[] {
  if (!track || notes.length === 0) return [];
  const seen = new Set<string>();
  const out: DrumPieceDescription[] = [];
  for (const n of notes) {
    const art = track.percussionArticulations?.[n.percussionArticulation];
    const rawMidi = art
      ? art.outputMidiNumber > 0
        ? art.outputMidiNumber
        : art.id
      : n.percussionArticulation;
    const desc = describeDrumMidi(Number.isFinite(rawMidi) && rawMidi > 0 ? rawMidi : 38);
    if (!seen.has(desc.label)) {
      seen.add(desc.label);
      out.push(desc);
    }
  }
  return out;
}

const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15, 17, 19]);
const DOUBLE_INLAY_FRETS = new Set([12]);

export function PracticeKaraokeHud({
  focusTrack,
  focusRole,
  snapshot,
  baseTempoBpm,
  targetBpm,
  onTargetBpmChange,
  metronomeOn,
  onToggleMetronome,
  metronomeConfig,
  onUpdateMetronomeConfig,
  onPreviewMetronomeClick,
  countInOn,
  onToggleCountIn,
  isLooping,
  hasRange,
  onToggleLoop,
  onLoopCurrentBar,
  onClearLoop,
  speedTrainer,
  onToggleSpeedTrainer,
  onUpdateSpeedTrainer,
  onResetSpeedTrainer,
  showFretboard,
  onToggleFretboard,
  liveMatchStatus = 'idle',
  onPreviewMidi,
}: PracticeKaraokeHudProps) {
  const [showMetronomePanel, setShowMetronomePanel] = useState(false);

  const staff = focusTrack?.staves[0] ?? null;
  const tuning = staff?.tuning ?? [];
  const isPercussion = Boolean(staff?.isPercussion || focusRole === 'drums');
  const isGuitar = focusRole === 'guitar' || (!isPercussion && tuning.length >= 6);
  const isStringed = Boolean(staff && tuning.length > 0 && !isPercussion);

  const currentBeat = snapshot.beat;
  const nextPlayableBeat = useMemo(() => {
    if (snapshot.nextBeat && !snapshot.nextBeat.isRest) return snapshot.nextBeat;
    return findNextPlayableBeat(currentBeat);
  }, [currentBeat, snapshot.nextBeat]);

  const currentNotes = useMemo(() => {
    if (!currentBeat || currentBeat.isRest) return [];
    return currentBeat.notes;
  }, [currentBeat]);

  const nextNotes = useMemo(() => {
    if (!nextPlayableBeat || nextPlayableBeat.isRest) return [];
    return nextPlayableBeat.notes;
  }, [nextPlayableBeat]);

  const currentDrumPieces = useMemo(
    () => (isPercussion ? extractDrumPieces(focusTrack, currentNotes) : []),
    [isPercussion, focusTrack, currentNotes]
  );

  const nextDrumPieces = useMemo(
    () => (isPercussion ? extractDrumPieces(focusTrack, nextNotes) : []),
    [isPercussion, focusTrack, nextNotes]
  );

  const rhythmInfo = useMemo(() => {
    if (!currentBeat) return { label: 'En attente', symbol: '♩' };
    return describeBeatRhythm(currentBeat);
  }, [currentBeat]);

  const maxFret = useMemo(() => {
    let highest = 15;
    for (const n of [...currentNotes, ...nextNotes]) {
      if (Number.isFinite(n.fret) && n.fret > highest) {
        highest = Math.min(22, n.fret + 2);
      }
    }
    return highest;
  }, [currentNotes, nextNotes]);

  const frets = useMemo(() => Array.from({ length: maxFret + 1 }, (_, i) => i), [maxFret]);

  const bpmPresets = useMemo(() => {
    const safeBase = Math.max(40, Math.round(baseTempoBpm));
    const slow = Math.max(35, Math.round(safeBase * 0.65));
    const medium = Math.max(45, Math.round(safeBase * 0.85));
    return [slow, medium, safeBase];
  }, [baseTempoBpm]);

  const pulseCount = Math.max(1, Math.min(12, snapshot.beatsPerBar || 4));
  const primaryNote = currentNotes[0] ?? null;
  const primaryNoteInfo = primaryNote ? midiToNoteInfo(primaryNote.realValue) : null;
  const primaryFingering =
    primaryNote && Number.isFinite(primaryNote.fret)
      ? computeBassFingering(primaryNote.fret, currentBeat)
      : null;

  const nextPrimaryNote = nextNotes[0] ?? null;
  const nextPrimaryNoteInfo = nextPrimaryNote ? midiToNoteInfo(nextPrimaryNote.realValue) : null;

  const multiNoteSummary = useMemo(() => {
    if (isPercussion || currentNotes.length <= 1) return null;
    return currentNotes
      .slice(0, 6)
      .map((n) => {
        const info = midiToNoteInfo(n.realValue);
        if (Number.isFinite(n.string) && Number.isFinite(n.fret)) {
          return `${info.intl} (${getShortStringName(n.string, tuning)}/${n.fret})`;
        }
        return info.fullIntl;
      })
      .join(' · ');
  }, [isPercussion, currentNotes, tuning]);

  return (
    <section className="rounded-xl border border-[#2b253d] bg-[#161320] p-4 text-[#ede9f5]">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
        {/* Zone A: Note / Accord / Batterie à jouer */}
        <div className="flex items-center gap-3.5 lg:col-span-4">
          <div className="flex h-14 min-w-[74px] px-2 shrink-0 flex-col items-center justify-center rounded-lg border border-[#663399]/60 bg-[#663399]/20">
            {isPercussion ? (
              currentDrumPieces.length > 0 ? (
                <>
                  <span className="font-['Outfit'] text-sm font-bold leading-tight text-[#e3d1f7]">
                    {currentDrumPieces[0].short}
                  </span>
                  {currentDrumPieces.length > 1 && (
                    <span className="mt-0.5 text-[10px] font-medium text-[#c9a7eb]">
                      +{currentDrumPieces.length - 1} coup(s)
                    </span>
                  )}
                </>
              ) : (
                <span className="font-mono text-xs text-[#8f86a8]">
                  {currentBeat?.isRest ? 'Silence' : '—'}
                </span>
              )
            ) : primaryNoteInfo ? (
              <>
                <span className="font-['Outfit'] text-xl font-bold leading-none text-[#e3d1f7] tabular-nums">
                  {primaryNoteInfo.fullIntl}
                </span>
                <span className="mt-0.5 text-[11px] font-medium text-[#c9a7eb]">
                  {currentNotes.length > 1
                    ? `Accord (${currentNotes.length} notes)`
                    : primaryNoteInfo.fullLatin}
                </span>
              </>
            ) : (
              <span className="font-mono text-xs text-[#8f86a8]">
                {currentBeat?.isRest ? 'Silence' : '—'}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-[#a39bb8]">
              <span className="truncate font-medium text-[#ede9f5]">
                {focusTrack
                  ? focusTrack.name
                  : isPercussion
                  ? 'Piste batterie'
                  : isGuitar
                  ? 'Piste guitare'
                  : 'Piste basse'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap font-mono tabular-nums text-[#c9a7eb]">
                {rhythmInfo.symbol} {rhythmInfo.label}
              </span>
            </div>

            <div className="mt-1 text-sm">
              {isPercussion ? (
                currentDrumPieces.length > 0 ? (
                  <span className="font-medium text-white">
                    {currentDrumPieces.map((p) => p.label).join(' · ')}
                  </span>
                ) : (
                  <span className="text-[#8f86a8]">
                    {currentBeat?.isRest ? 'Temps de silence' : 'Lancez la lecture pour suivre les coups'}
                  </span>
                )
              ) : multiNoteSummary ? (
                <span className="font-medium text-white tabular-nums">{multiNoteSummary}</span>
              ) : primaryNote &&
                Number.isFinite(primaryNote.string) &&
                Number.isFinite(primaryNote.fret) ? (
                <span className="font-medium text-white tabular-nums">
                  Corde {getStringLabel(primaryNote.string, tuning)} · Case{' '}
                  <strong className="text-[#c9a7eb]">{primaryNote.fret}</strong>
                  {primaryFingering && (
                    <span className="text-[#a39bb8]">
                      {' '}
                      ·{' '}
                      <strong className="text-[#e3d1f7]">
                        {primaryFingering.finger === 0
                          ? 'Vide (0)'
                          : `Doigt ${primaryFingering.finger} (${primaryFingering.fingerName})`}
                      </strong>
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-[#8f86a8]">
                  {currentBeat?.isRest ? 'Temps de silence' : 'Sélectionnez une note ou lancez la lecture'}
                </span>
              )}
            </div>

            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#8f86a8]">
              <span>Suivante :</span>
              {isPercussion ? (
                nextDrumPieces.length > 0 ? (
                  <span className="truncate font-mono text-amber-300/95">
                    {nextDrumPieces.map((p) => p.short).join(' + ')}
                  </span>
                ) : (
                  <span>—</span>
                )
              ) : nextPrimaryNote && nextPrimaryNoteInfo ? (
                <span className="truncate font-mono text-amber-300/95 tabular-nums">
                  {nextNotes.length > 1
                    ? `${nextPrimaryNoteInfo.fullIntl} +${nextNotes.length - 1}`
                    : `${nextPrimaryNoteInfo.fullIntl} (${nextPrimaryNoteInfo.fullLatin})`}
                  {Number.isFinite(nextPrimaryNote.string) && Number.isFinite(nextPrimaryNote.fret)
                    ? ` · ${getShortStringName(nextPrimaryNote.string, tuning)}/${nextPrimaryNote.fret}`
                    : ''}
                </span>
              ) : (
                <span>—</span>
              )}
            </div>
          </div>
        </div>

        {/* Zone B: Mesure, BPM & Pulsation rythmique */}
        <div className="flex flex-col gap-2 border-t border-[#2b253d] pt-3 lg:col-span-4 lg:border-t-0 lg:border-l lg:border-r lg:px-4 lg:pt-0">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono tabular-nums text-[#ede9f5]">
              Mesure {snapshot.barIndex + 1} / {Math.max(1, snapshot.totalBars)}
            </span>
            <span className="font-mono tabular-nums text-[#c9a7eb]">
              {targetBpm} BPM
              {targetBpm !== Math.round(baseTempoBpm) && (
                <span className="text-[#8f86a8]"> (orig. {Math.round(baseTempoBpm)})</span>
              )}
            </span>
            <span className="font-mono tabular-nums text-[#8f86a8]">
              {formatTimeMs(snapshot.currentMs)} / {formatTimeMs(snapshot.endMs)}
            </span>
          </div>

          <div className="flex items-center gap-1.5" aria-label="Pulsation rythmique">
            {Array.from({ length: pulseCount }, (_, idx) => {
              const isCurrent = idx === snapshot.beatInBar;
              const isDownbeat = idx === 0;
              return (
                <div
                  key={idx}
                  className={`flex h-7 flex-1 items-center justify-center rounded-md border font-mono text-xs font-semibold tabular-nums transition-colors duration-75 ${
                    isCurrent
                      ? isDownbeat
                        ? 'border-[#8a4fd1] bg-[#663399] text-white'
                        : 'border-[#663399]/70 bg-[#663399]/60 text-[#ede9f5]'
                      : 'border-[#2b253d] bg-[#1e1a2b] text-[#8f86a8]'
                  }`}
                >
                  {idx + 1}
                </div>
              );
            })}
          </div>
        </div>

        {/* Zone C: Outils d'entraînement en BPM & Métronome personnalisable */}
        <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-4 lg:justify-end">
          <div className="flex items-center gap-1 rounded-lg border border-[#2b253d] bg-[#0d0b12]/70 p-1">
            <button
              type="button"
              onClick={() => onTargetBpmChange(Math.max(30, targetBpm - 5))}
              className="rounded-md px-2 py-1.5 font-mono text-xs font-semibold text-[#a39bb8] hover:bg-[#1e1a2b] hover:text-white"
              title="Réduire de 5 BPM"
              aria-label="Diminuer de 5 BPM"
            >
              -5
            </button>
            {bpmPresets.map((bpmVal) => (
              <button
                key={bpmVal}
                type="button"
                onClick={() => onTargetBpmChange(bpmVal)}
                className={`rounded-md px-2 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                  targetBpm === bpmVal
                    ? 'bg-[#663399] text-white'
                    : 'text-[#a39bb8] hover:bg-[#1e1a2b] hover:text-white'
                }`}
                title={`Régler le tempo à ${bpmVal} BPM`}
              >
                {bpmVal} BPM
              </button>
            ))}
            <button
              type="button"
              onClick={() => onTargetBpmChange(Math.min(240, targetBpm + 5))}
              className="rounded-md px-2 py-1.5 font-mono text-xs font-semibold text-[#a39bb8] hover:bg-[#1e1a2b] hover:text-white"
              title="Augmenter de 5 BPM"
              aria-label="Augmenter de 5 BPM"
            >
              +5
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-[#2b253d]">
              <button
                type="button"
                onClick={onToggleMetronome}
                aria-pressed={metronomeOn}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  metronomeOn
                    ? 'bg-[#663399]/35 text-[#e3d1f7]'
                    : 'bg-[#1e1a2b] text-[#b8b0cc] hover:text-white'
                }`}
                title="Activer ou couper le métronome"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Métronome
              </button>
              <button
                type="button"
                onClick={() => setShowMetronomePanel((v) => !v)}
                aria-expanded={showMetronomePanel}
                title="Personnaliser le son, les subdivisions et le volume du métronome"
                aria-label="Réglages du métronome"
                className={`border-l border-[#2b253d] px-2 py-1.5 transition-colors ${
                  showMetronomePanel
                    ? 'bg-[#663399] text-white'
                    : 'bg-[#1e1a2b] text-[#a39bb8] hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleCountIn}
              aria-pressed={countInOn}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                countInOn
                  ? 'border-[#8a4fd1] bg-[#663399]/25 text-[#e3d1f7]'
                  : 'border-[#2b253d] bg-[#1e1a2b] text-[#b8b0cc] hover:text-white'
              }`}
              title={`Décompte de ${metronomeConfig.countInBars} mesure(s) avant de jouer`}
            >
              <Timer className="h-3.5 w-3.5" />
              Décompte ({metronomeConfig.countInBars}m)
            </button>

            <button
              type="button"
              onClick={hasRange ? onToggleLoop : onLoopCurrentBar}
              aria-pressed={isLooping}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isLooping
                  ? 'border-[#8a4fd1] bg-[#663399]/25 text-[#e3d1f7]'
                  : 'border-[#2b253d] bg-[#1e1a2b] text-[#b8b0cc] hover:text-white'
              }`}
              title="Boucler la mesure courante"
            >
              <Repeat className="h-3.5 w-3.5" />
              {isLooping ? 'Boucle' : 'Boucler'}
            </button>

            <button
              type="button"
              onClick={onToggleSpeedTrainer}
              aria-expanded={speedTrainer.enabled}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                speedTrainer.enabled
                  ? 'border-[#8a4fd1] bg-[#663399] text-white'
                  : 'border-[#2b253d] bg-[#1e1a2b] text-[#b8b0cc] hover:text-white'
              }`}
              title="Accélérer progressivement le tempo en BPM à chaque boucle"
            >
              <TrendingUp className="h-3.5 w-3.5" />
              Trainer BPM
            </button>

            {hasRange && (
              <button
                type="button"
                onClick={onClearLoop}
                className="rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-2.5 py-1.5 text-xs text-[#b8b0cc] hover:text-white whitespace-nowrap shrink-0"
              >
                Effacer
              </button>
            )}

            {(isStringed || isPercussion) && (
              <button
                type="button"
                onClick={onToggleFretboard}
                aria-expanded={showFretboard}
                className="inline-flex items-center gap-1 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-2.5 py-1.5 text-xs text-[#b8b0cc] hover:text-white whitespace-nowrap shrink-0"
                title={
                  isPercussion
                    ? 'Afficher ou masquer le kit de batterie en direct'
                    : isGuitar
                    ? 'Afficher ou masquer le manche de guitare'
                    : 'Afficher ou masquer le manche de basse'
                }
              >
                {isPercussion ? 'Kit batterie' : 'Manche'}
                {showFretboard ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tiroir Métronome Personnalisable */}
      {showMetronomePanel && (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-[#2b253d] pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-[#e3d1f7]">Métronome personnalisable</span>

            <label className="flex items-center gap-1.5 text-[#a39bb8]">
              <span>Son</span>
              <select
                value={metronomeConfig.sound}
                onChange={(e) => {
                  const sound = e.target.value as MetronomeSound;
                  onUpdateMetronomeConfig({ sound });
                }}
                className="rounded-md border border-[#2b253d] bg-[#0d0b12] px-2 py-1 text-xs text-white"
              >
                {METRONOME_SOUND_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => onPreviewMetronomeClick('downbeat')}
              className="rounded-md border border-[#2b253d] bg-[#1e1a2b] px-2.5 py-1 text-xs text-[#e3d1f7] hover:bg-[#2b253d] whitespace-nowrap shrink-0"
            >
              Tester le clic
            </button>

            <label className="flex items-center gap-1.5 text-[#a39bb8]">
              <span>Subdivision</span>
              <select
                value={metronomeConfig.subdivision}
                onChange={(e) =>
                  onUpdateMetronomeConfig({
                    subdivision: Number(e.target.value) as MetronomeSubdivision,
                  })
                }
                className="rounded-md border border-[#2b253d] bg-[#0d0b12] px-2 py-1 text-xs text-white"
              >
                {METRONOME_SUBDIVISION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[#a39bb8]">
              <span>Décompte</span>
              <select
                value={metronomeConfig.countInBars}
                onChange={(e) =>
                  onUpdateMetronomeConfig({ countInBars: Number(e.target.value) === 2 ? 2 : 1 })
                }
                className="rounded-md border border-[#2b253d] bg-[#0d0b12] px-2 py-1 text-xs text-white"
              >
                <option value={1}>1 mesure</option>
                <option value={2}>2 mesures</option>
              </select>
            </label>

            <label className="flex items-center gap-2 text-[#a39bb8]">
              <span>Volume</span>
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                value={metronomeConfig.volume}
                onChange={(e) => onUpdateMetronomeConfig({ volume: Number(e.target.value) })}
                className="w-24 cursor-pointer accent-[#663399]"
                aria-label="Volume du métronome"
              />
              <span className="w-10 font-mono text-white tabular-nums">
                {Math.round(metronomeConfig.volume * 100)}%
              </span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[#c6bed8]">
              <input
                type="checkbox"
                checked={metronomeConfig.accentDownbeat}
                onChange={(e) => onUpdateMetronomeConfig({ accentDownbeat: e.target.checked })}
                className="accent-[#663399]"
              />
              <span>Accentuer 1er temps</span>
            </label>
          </div>
        </div>
      )}

      {/* Tiroir Speed Trainer progressif en BPM */}
      {speedTrainer.enabled && (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-[#2b253d] pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-[#e3d1f7]">Speed Trainer sur boucle</span>

            <label className="flex items-center gap-1.5 text-[#a39bb8]">
              <span>Départ</span>
              <input
                type="number"
                min={30}
                max={235}
                step={1}
                value={speedTrainer.startBpm}
                onChange={(e) => {
                  const val = Math.max(30, Math.min(235, Number(e.target.value) || 60));
                  onUpdateSpeedTrainer({ startBpm: val });
                }}
                className="w-16 rounded-md border border-[#2b253d] bg-[#0d0b12] px-2 py-1 font-mono text-white tabular-nums"
              />
              <span className="font-mono text-[#8f86a8]">BPM</span>
            </label>

            <label className="flex items-center gap-1.5 text-[#a39bb8]">
              <span>Cible</span>
              <input
                type="number"
                min={35}
                max={240}
                step={1}
                value={speedTrainer.goalBpm}
                onChange={(e) => {
                  const val = Math.max(35, Math.min(240, Number(e.target.value) || 92));
                  onUpdateSpeedTrainer({ goalBpm: val });
                }}
                className="w-16 rounded-md border border-[#2b253d] bg-[#0d0b12] px-2 py-1 font-mono text-white tabular-nums"
              />
              <span className="font-mono text-[#8f86a8]">BPM</span>
            </label>

            <label className="flex items-center gap-1.5 text-[#a39bb8]">
              <span>Pas</span>
              <select
                value={speedTrainer.stepBpm}
                onChange={(e) => onUpdateSpeedTrainer({ stepBpm: Number(e.target.value) })}
                className="rounded-md border border-[#2b253d] bg-[#0d0b12] px-2 py-1 font-mono text-white tabular-nums"
              >
                <option value={2}>+2 BPM</option>
                <option value={4}>+4 BPM</option>
                <option value={5}>+5 BPM</option>
                <option value={10}>+10 BPM</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[#a39bb8]">
              <span>Palier</span>
              <select
                value={speedTrainer.loopsPerStep}
                onChange={(e) => onUpdateSpeedTrainer({ loopsPerStep: Number(e.target.value) })}
                className="rounded-md border border-[#2b253d] bg-[#0d0b12] px-2 py-1 font-mono text-white tabular-nums"
              >
                <option value={1}>1 tour</option>
                <option value={2}>2 tours</option>
                <option value={4}>4 tours</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-[#c9a7eb] tabular-nums">
              {targetBpm >= speedTrainer.goalBpm
                ? `Objectif atteint (${speedTrainer.goalBpm} BPM)`
                : `Tour ${speedTrainer.currentLoopPass + 1} / ${speedTrainer.loopsPerStep} · Actuel : ${targetBpm} BPM`}
            </span>

            <button
              type="button"
              onClick={onResetSpeedTrainer}
              className="inline-flex items-center gap-1 rounded-md border border-[#2b253d] bg-[#1e1a2b] px-2.5 py-1 text-xs text-[#ede9f5] hover:bg-[#2b253d] whitespace-nowrap shrink-0"
              title="Revenir au BPM de départ du Trainer"
            >
              <RotateCcw className="h-3 w-3" />
              Recommencer
            </button>
          </div>
        </div>
      )}

      {/* Kit Batterie en direct (lorsque la piste sélectionnée est une batterie) */}
      {isPercussion && showFretboard && (
        <div className="mt-3.5 border-t border-[#2b253d] pt-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {DRUM_KIT_PIECES.map((piece) => {
              const activeHits = currentDrumPieces.filter((p) => p.group === piece.id);
              const upcomingHits = nextDrumPieces.filter((p) => p.group === piece.id);
              const isActive = activeHits.length > 0;
              const isNext = !isActive && upcomingHits.length > 0;

              return (
                <button
                  key={piece.id}
                  type="button"
                  onClick={() => onPreviewMidi?.(piece.previewMidi)}
                  title={`Écouter ${piece.label}`}
                  className={`flex flex-col items-start justify-between rounded-lg border px-3 py-2.5 text-left transition-all ${
                    isActive
                      ? 'border-[#c9a7eb] bg-[#663399] text-white shadow-md shadow-[#663399]/30'
                      : isNext
                      ? 'border-amber-400/80 bg-[#0d0b12] text-amber-200'
                      : 'border-[#2b253d] bg-[#0d0b12] text-[#b8b0cc] hover:border-[#4d426c] hover:text-white'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-['Outfit'] text-xs font-semibold">{piece.label}</span>
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isActive ? 'bg-white' : isNext ? 'bg-amber-400' : 'bg-[#3a3252]'
                      }`}
                    />
                  </div>
                  <span className="mt-1 font-mono text-[11px] opacity-85">
                    {isActive
                      ? activeHits.map((h) => h.short).join(' · ')
                      : isNext
                      ? `Bientôt : ${upcomingHits.map((h) => h.short).join(' · ')}`
                      : piece.short}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8f86a8]">
            <span>Cliquez sur un élément du kit pour l’écouter · Astuce : utilisez le zoom 125% sur la partition ci-dessous pour grossir les têtes de notes.</span>
            <span className="text-[#a39bb8]">Violet : coup actif · Ambre : coup suivant</span>
          </div>
        </div>
      )}

      {/* Manche interactif Basse ou Guitare avec doigtés main gauche */}
      {isStringed && showFretboard && (
        <div className="mt-3.5 overflow-x-auto border-t border-[#2b253d] pt-3">
          <div className="min-w-[760px] rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-2.5">
            <div
              className="mb-1 grid items-center gap-1 text-center font-mono text-[10px] text-[#7c7396] tabular-nums"
              style={{ gridTemplateColumns: `52px repeat(${frets.length}, minmax(30px, 1fr))` }}
            >
              <span className="text-left text-[10px] text-[#a39bb8]">Corde</span>
              {frets.map((fret) => (
                <span key={fret} className={INLAY_FRETS.has(fret) ? 'font-semibold text-[#c9a7eb]' : ''}>
                  {fret}
                </span>
              ))}
            </div>

            <div className="relative space-y-1.5">
              {tuning.map((openMidi, topIdx) => {
                const stringNum = tuning.length - topIdx;
                const openInfo = midiToNoteInfo(openMidi);
                const thickness = isGuitar
                  ? Math.min(2.6, 0.9 + topIdx * 0.3)
                  : Math.min(3.2, 1.1 + topIdx * 0.45);

                return (
                  <div
                    key={stringNum}
                    className="grid items-center gap-1"
                    style={{ gridTemplateColumns: `52px repeat(${frets.length}, minmax(30px, 1fr))` }}
                  >
                    <div className="flex items-center gap-1.5 pr-1 font-mono text-xs font-semibold text-[#ede9f5]">
                      <span>{openInfo.intl}</span>
                      <span className="text-[10px] font-normal text-[#7c7396]">{openInfo.latin}</span>
                    </div>

                    {frets.map((fret) => {
                      const activeNote = currentNotes.find(
                        (n) => n.string === stringNum && n.fret === fret
                      );
                      const upcomingNote = !activeNote
                        ? nextNotes.find((n) => n.string === stringNum && n.fret === fret)
                        : undefined;

                      const noteName = activeNote
                        ? midiToNoteInfo(activeNote.realValue).intl
                        : upcomingNote
                        ? midiToNoteInfo(upcomingNote.realValue).intl
                        : null;

                      const fingerHint = activeNote
                        ? computeBassFingering(fret, currentBeat)
                        : upcomingNote
                        ? computeBassFingering(fret, nextPlayableBeat)
                        : null;

                      const showInlay =
                        topIdx === Math.floor(tuning.length / 2) &&
                        INLAY_FRETS.has(fret) &&
                        !activeNote &&
                        !upcomingNote;

                      const cellMidi = openMidi + fret;
                      const cellNote = midiToNoteInfo(cellMidi);
                      return (
                        <button
                          key={fret}
                          type="button"
                          onClick={() => onPreviewMidi?.(cellMidi)}
                          title={`Corde ${openInfo.intl} · Case ${fret} (${cellNote.fullIntl} / ${cellNote.fullLatin})${
                            fingerHint ? ` · ${fingerHint.fingerName}` : ''
                          }`}
                          className={`relative flex h-6 items-center justify-center border-r transition-colors hover:bg-[#1e1a2b] focus:outline-none ${
                            fret === 0
                              ? 'border-r-2 border-[#a39bb8] bg-[#161320]'
                              : 'border-[#252036]'
                          }`}
                        >
                          <span
                            className="pointer-events-none absolute inset-x-0 bg-[#5c5375]/75"
                            style={{ height: `${thickness}px` }}
                          />

                          {showInlay && (
                            <span
                              className={`pointer-events-none z-0 rounded-full bg-[#3a3252] ${
                                DOUBLE_INLAY_FRETS.has(fret)
                                  ? 'h-2.5 w-2.5 ring-2 ring-[#4d426c]'
                                  : 'h-2 w-2'
                              }`}
                            />
                          )}

                          {activeNote && fingerHint && (
                            <span
                              className={`z-10 flex h-5 min-w-[28px] items-center justify-center rounded-full px-1 font-mono text-[11px] font-bold text-white ring-2 ${
                                liveMatchStatus === 'match'
                                  ? 'bg-emerald-600 ring-emerald-300'
                                  : 'bg-[#663399] ring-[#c9a7eb]/70'
                              }`}
                            >
                              {noteName}
                              <span className="ml-0.5 text-[9px] font-semibold text-[#e3d1f7]">
                                {fingerHint.shortLabel}
                              </span>
                            </span>
                          )}

                          {upcomingNote && fingerHint && (
                            <span className="z-10 flex h-5 min-w-[26px] items-center justify-center rounded-full border-2 border-amber-400/90 bg-[#0d0b12] px-1 font-mono text-[10px] font-semibold text-amber-300">
                              {noteName}
                              <span className="ml-0.5 text-[9px] text-amber-200/80">
                                {fingerHint.shortLabel}
                              </span>
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#252036] pt-1.5 text-[11px] text-[#8f86a8]">
              <span>
                {isGuitar
                  ? 'Manche Guitare · Doigtés main gauche : 0 Vide · 1 Index · 2 Majeur · 3 Annulaire · 4 Auriculaire'
                  : 'Manche Basse · Doigtés main gauche : 0 Vide · 1 Index · 2 Majeur · 3 Annulaire · 4 Auriculaire'}
              </span>
              <span className="text-[#a39bb8]">
                Violet : note active · Ambre : note suivante
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
