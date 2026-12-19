import * as alphaTab from '@coderline/alphatab';
import type { ClickKind, MetronomeSubdivision } from '../../lib/customMetronome';

export interface BarPositionInfo {
  barIndex: number;
  beatInBar: number;
  beatsPerBar: number;
}

export interface MetronomeSlot {
  slotKey: string;
  kind: ClickKind;
}

export function findMasterBarForTick(
  score: alphaTab.model.Score,
  tick: number
): BarPositionInfo {
  const masterBars = score.masterBars;
  if (!masterBars.length) {
    return { barIndex: 0, beatInBar: 0, beatsPerBar: 4 };
  }

  let low = 0;
  let high = masterBars.length - 1;
  let foundIdx = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (masterBars[mid].start <= tick) {
      foundIdx = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const mb = masterBars[foundIdx];
  const beatsPerBar = Math.max(1, mb.timeSignatureNumerator || 4);
  const ticksPerBeat = (960 * 4) / Math.max(1, mb.timeSignatureDenominator || 4);
  const offset = Math.max(0, tick - mb.start);
  const beatInBar = Math.min(beatsPerBar - 1, Math.floor(offset / ticksPerBeat));

  return {
    barIndex: foundIdx,
    beatInBar,
    beatsPerBar,
  };
}

export function resolveMetronomeSlot(
  score: alphaTab.model.Score,
  tick: number,
  barInfo: BarPositionInfo,
  subdivision: MetronomeSubdivision
): MetronomeSlot | null {
  const mb = score.masterBars[barInfo.barIndex];
  if (!mb) return null;

  const ticksPerBeat = (960 * 4) / Math.max(1, mb.timeSignatureDenominator || 4);
  const offsetInBar = Math.max(0, tick - mb.start);
  const subIndex = Math.min(
    subdivision - 1,
    Math.floor((offsetInBar % ticksPerBeat) / (ticksPerBeat / subdivision))
  );
  const slotKey = `${barInfo.barIndex}:${barInfo.beatInBar}:${subIndex}`;
  const kind: ClickKind =
    subIndex > 0 ? 'subdivision' : barInfo.beatInBar === 0 ? 'downbeat' : 'beat';

  return { slotKey, kind };
}

export function isLoopWrapDetected(params: {
  prevTick: number | null;
  currentTick: number;
  rangeStartTick: number;
  rangeEndTick: number;
  recentlySeeked: boolean;
}): boolean {
  const { prevTick, currentTick, rangeStartTick, rangeEndTick, recentlySeeked } = params;
  if (recentlySeeked || prevTick === null) return false;
  const span = Math.max(1, rangeEndTick - rangeStartTick);
  return (
    prevTick >= rangeStartTick + span * 0.65 &&
    currentTick <= rangeStartTick + span * 0.35 &&
    currentTick < prevTick
  );
}

export function buildPreviewMidiFile(
  midi: number,
  program: number,
  isPercussion: boolean
): alphaTab.midi.MidiFile {
  const channel = isPercussion ? 9 : 0;
  const midiFile = new alphaTab.midi.MidiFile();
  midiFile.format = alphaTab.midi.MidiFileFormat.SingleTrackMultiChannel;
  midiFile.division = 960;
  midiFile.addEvent(new alphaTab.midi.TempoChangeEvent(0, 500000));
  if (!isPercussion) {
    midiFile.addEvent(new alphaTab.midi.ProgramChangeEvent(0, 0, channel, program));
  }
  midiFile.addEvent(new alphaTab.midi.ControlChangeEvent(0, 0, channel, 7, 127));
  midiFile.addEvent(new alphaTab.midi.ControlChangeEvent(0, 0, channel, 11, 127));
  midiFile.addEvent(new alphaTab.midi.NoteOnEvent(0, 0, channel, midi, 115));
  midiFile.addEvent(new alphaTab.midi.NoteOffEvent(0, 640, channel, midi, 0));
  return midiFile;
}
