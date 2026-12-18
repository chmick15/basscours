import * as alphaTab from '@coderline/alphatab';

export type FingerNumber = 0 | 1 | 2 | 3 | 4;

export interface FingeringHint {
  finger: FingerNumber;
  shortLabel: string;
  fingerName: string;
  anchorFret: number;
}

const FINGER_NAMES: Record<FingerNumber, string> = {
  0: 'Corde à vide',
  1: 'Index',
  2: 'Majeur',
  3: 'Annulaire',
  4: 'Auriculaire',
};

function collectLocalNonZeroFrets(centerBeat: alphaTab.model.Beat | null): number[] {
  if (!centerBeat) return [];
  const frets: number[] = [];

  const pushBeat = (beat: alphaTab.model.Beat | null) => {
    if (!beat || beat.isRest) return;
    for (const note of beat.notes) {
      if (Number.isFinite(note.fret) && note.fret > 0) {
        frets.push(note.fret);
      }
    }
  };

  pushBeat(centerBeat);

  let prev = centerBeat.previousBeat;
  for (let i = 0; i < 2 && prev; i++) {
    pushBeat(prev);
    prev = prev.previousBeat;
  }

  let next = centerBeat.nextBeat;
  for (let i = 0; i < 4 && next; i++) {
    pushBeat(next);
    next = next.nextBeat;
  }

  return frets;
}

/**
 * Computes ergonomic 1-finger-per-fret left-hand bass fingering for a given fret
 * inside a local phrase window of beats.
 */
export function computeBassFingering(
  fret: number,
  contextBeat: alphaTab.model.Beat | null
): FingeringHint {
  if (!Number.isFinite(fret) || fret <= 0) {
    return {
      finger: 0,
      shortLabel: '0',
      fingerName: FINGER_NAMES[0],
      anchorFret: 1,
    };
  }

  const windowFrets = collectLocalNonZeroFrets(contextBeat).filter(
    (f) => Math.abs(f - fret) <= 3
  );

  if (windowFrets.length === 0) {
    windowFrets.push(fret);
  }

  const minFret = Math.min(...windowFrets);
  const maxFret = Math.max(...windowFrets);

  let anchorFret: number;
  if (maxFret <= 4) {
    // Standard 1st position box (frets 1-4)
    anchorFret = 1;
  } else if (maxFret - minFret <= 3) {
    anchorFret = minFret;
  } else {
    anchorFret = Math.max(1, Math.min(fret, maxFret - 3));
  }

  const offset = fret - anchorFret;
  let finger: FingerNumber;
  if (offset <= 0) {
    finger = 1;
  } else if (offset === 1) {
    finger = 2;
  } else if (offset === 2) {
    finger = 3;
  } else {
    finger = 4;
  }

  return {
    finger,
    shortLabel: String(finger),
    fingerName: FINGER_NAMES[finger],
    anchorFret,
  };
}
