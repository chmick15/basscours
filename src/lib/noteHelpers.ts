import * as alphaTab from '@coderline/alphatab';

const NOTE_NAMES_INTL = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_NAMES_LATIN = ['Do', 'Do#', 'Ré', 'Mib', 'Mi', 'Fa', 'Fa#', 'Sol', 'Lab', 'La', 'Sib', 'Si'];

export interface FormattedNoteInfo {
  midi: number;
  intl: string;
  latin: string;
  octave: number;
  fullIntl: string;
  fullLatin: string;
}

export function midiToNoteInfo(midi: number): FormattedNoteInfo {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const pc = clamped % 12;
  const octave = Math.floor(clamped / 12) - 1;
  const intl = NOTE_NAMES_INTL[pc];
  const latin = NOTE_NAMES_LATIN[pc];
  return {
    midi: clamped,
    intl,
    latin,
    octave,
    fullIntl: `${intl}${octave}`,
    fullLatin: `${latin}${octave}`,
  };
}

export function getStringLabel(stringNumber: number, tuning: number[]): string {
  if (!tuning.length || stringNumber < 1 || stringNumber > tuning.length) {
    return `Corde ${stringNumber}`;
  }
  const openMidi = tuning[tuning.length - stringNumber];
  const info = midiToNoteInfo(openMidi);
  return `${info.intl} (${info.latin})`;
}

export function getShortStringName(stringNumber: number, tuning: number[]): string {
  if (!tuning.length || stringNumber < 1 || stringNumber > tuning.length) {
    return String(stringNumber);
  }
  const openMidi = tuning[tuning.length - stringNumber];
  return midiToNoteInfo(openMidi).intl;
}

export function describeBeatRhythm(beat: alphaTab.model.Beat): {
  label: string;
  symbol: string;
} {
  const { Duration } = alphaTab.model;
  let label = 'Noire';
  let symbol = '♩';

  switch (beat.duration) {
    case Duration.QuadrupleWhole:
    case Duration.DoubleWhole:
    case Duration.Whole:
      label = 'Ronde';
      symbol = '𝅝';
      break;
    case Duration.Half:
      label = 'Blanche';
      symbol = '𝅗𝅥';
      break;
    case Duration.Quarter:
      label = 'Noire';
      symbol = '♩';
      break;
    case Duration.Eighth:
      label = 'Croche';
      symbol = '♪';
      break;
    case Duration.Sixteenth:
      label = 'Double-croche';
      symbol = '♬';
      break;
    case Duration.ThirtySecond:
      label = 'Triple-croche';
      symbol = '♬';
      break;
    case Duration.SixtyFourth:
    case Duration.OneHundredTwentyEighth:
    case Duration.TwoHundredFiftySixth:
      label = 'Quadruple-croche';
      symbol = '♬';
      break;
  }

  if (beat.dots === 1) {
    label += ' pointée';
  } else if (beat.dots === 2) {
    label += ' doublement pointée';
  }

  if (beat.hasTuplet) {
    if (beat.tupletNumerator === 3) {
      label += ' · Triolet';
    } else if (beat.tupletNumerator > 1) {
      label += ` · ${beat.tupletNumerator}:${beat.tupletDenominator}`;
    }
  }

  if (beat.isRest) {
    label = `Silence (${label})`;
  }

  return { label, symbol };
}

export function formatTimeMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
