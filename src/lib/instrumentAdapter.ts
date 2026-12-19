import * as alphaTab from '@coderline/alphatab';

export type InstrumentRole =
  | 'bass'
  | 'guitar'
  | 'piano_lh'
  | 'piano_rh'
  | 'vocals'
  | 'drums'
  | 'other';

export type ClefChoice = 'auto' | 'F4' | 'G2' | 'neutral';
export type DisplayMode = 'both' | 'standard' | 'tab';
export type InstrumentPracticeMode = 'bass' | 'guitar' | 'drums' | 'all';

export interface DrumPieceDescription {
  midi: number;
  label: string;
  short: string;
  group: 'kick' | 'snare' | 'hihat' | 'tom' | 'crash' | 'ride';
}

export const DRUM_KIT_PIECES: Array<{
  id: DrumPieceDescription['group'];
  label: string;
  short: string;
  previewMidi: number;
}> = [
  { id: 'kick', label: 'Grosse caisse', short: 'Kick', previewMidi: 36 },
  { id: 'snare', label: 'Caisse claire', short: 'Snare', previewMidi: 38 },
  { id: 'hihat', label: 'Charley', short: 'Hi-Hat', previewMidi: 42 },
  { id: 'tom', label: 'Toms', short: 'Toms', previewMidi: 48 },
  { id: 'crash', label: 'Crash', short: 'Crash', previewMidi: 49 },
  { id: 'ride', label: 'Ride', short: 'Ride', previewMidi: 51 },
];

export function describeDrumMidi(midi: number): DrumPieceDescription {
  switch (midi) {
    case 31:
      return { midi, label: 'Baguettes (Sticks)', short: 'Sticks', group: 'hihat' };
    case 35:
    case 36:
      return { midi, label: 'Grosse caisse', short: 'Kick', group: 'kick' };
    case 37:
    case 91:
      return { midi, label: 'Rimshot / Baguette', short: 'Rim', group: 'snare' };
    case 38:
    case 40:
      return { midi, label: 'Caisse claire', short: 'Snare', group: 'snare' };
    case 42:
      return { midi, label: 'Charley fermé', short: 'HH Fermé', group: 'hihat' };
    case 44:
      return { midi, label: 'Charley pédale', short: 'HH Péd.', group: 'hihat' };
    case 46:
    case 92:
      return { midi, label: midi === 92 ? 'Charley mi-ouvert' : 'Charley ouvert', short: 'HH Ouv.', group: 'hihat' };
    case 50:
      return { midi, label: 'Tom aigu', short: 'Tom 1', group: 'tom' };
    case 48:
      return { midi, label: 'Tom médium', short: 'Tom 2', group: 'tom' };
    case 47:
    case 45:
      return { midi, label: 'Tom grave', short: 'Tom 3', group: 'tom' };
    case 41:
    case 43:
      return { midi, label: 'Tom basse', short: 'Floor', group: 'tom' };
    case 49:
    case 57:
    case 55:
    case 52:
    case 95:
    case 96:
    case 97:
    case 98:
      return { midi, label: midi === 52 || midi === 96 ? 'China' : midi === 55 || midi === 95 ? 'Splash' : 'Crash', short: 'Crash', group: 'crash' };
    case 51:
    case 53:
    case 59:
    case 93:
    case 94:
      return { midi, label: midi === 53 ? 'Ride (cloche)' : 'Ride', short: 'Ride', group: 'ride' };
    default:
      return {
        midi,
        label: `Percussion #${midi}`,
        short: `#${midi}`,
        group: midi >= 49 ? 'ride' : 'snare',
      };
  }
}

const STANDARD_DRUM_LAYOUT: Record<number, [number, number, number, number, number?]> = {
  31: [-1, 57513, 57513, 57513, 42], // Sticks -> Hi-Hat x
  35: [8, 57508, 57507, 57506], // Acoustic Kick
  36: [7, 57508, 57507, 57506], // Kick Drum (bottom space)
  37: [3, 57513, 57513, 57513], // Side stick (X on C5)
  38: [3, 57508, 57507, 57506], // Snare
  40: [3, 57508, 57507, 57506], // Electric Snare
  41: [6, 57508, 57507, 57506], // Low Floor Tom
  42: [-1, 57513, 57513, 57513], // Closed Hi-Hat (X above staff)
  43: [6, 57508, 57507, 57506], // High Floor Tom
  44: [9, 57513, 57513, 57513], // Pedal Hi-Hat (X below staff)
  45: [5, 57508, 57507, 57506], // Low Tom
  46: [-1, 57523, 57523, 57523], // Open Hi-Hat (circle-X above staff)
  47: [4, 57508, 57507, 57506], // Low-Mid Tom
  48: [2, 57508, 57507, 57506], // Hi-Mid Tom
  49: [-2, 57592, 57592, 57592], // Crash 1
  50: [1, 57508, 57507, 57506], // High Tom
  51: [0, 57513, 57513, 57513], // Ride Cymbal 1 (top line/space)
  52: [-3, 57593, 57593, 57593], // China
  53: [0, 57565, 57565, 57565], // Ride Bell (diamond)
  55: [-2, 57513, 57513, 57513], // Splash
  56: [0, 57534, 57532, 57531], // Cowbell
  57: [-1, 57592, 57592, 57592], // Crash 2
  59: [0, 57513, 57513, 57513], // Ride Cymbal 2
  91: [3, 57565, 57565, 57565, 38],
  92: [-1, 57591, 57591, 57591, 46],
  93: [0, 57513, 57513, 57513, 51],
  94: [0, 57513, 57513, 57513, 51],
  95: [-2, 57513, 57513, 57513, 55],
  96: [-3, 57593, 57593, 57593, 52],
  97: [-2, 57592, 57592, 57592, 49],
  98: [-1, 57592, 57592, 57592, 57],
};

export function normalizePercussionTrack(track: alphaTab.model.Track): void {
  if (!track.percussionArticulations) return;
  for (const art of track.percussionArticulations) {
    const midi = art.outputMidiNumber > 0 ? art.outputMidiNumber : art.id;
    const spec = STANDARD_DRUM_LAYOUT[midi];
    if (spec) {
      art.staffLine = spec[0];
      art.noteHeadDefault = spec[1] as alphaTab.model.MusicFontSymbol;
      art.noteHeadHalf = spec[2] as alphaTab.model.MusicFontSymbol;
      art.noteHeadWhole = spec[3] as alphaTab.model.MusicFontSymbol;
      if (spec[4] !== undefined) {
        art.outputMidiNumber = spec[4];
      }
    }
  }
}

export function getTracksForPracticeMode(
  score: alphaTab.model.Score,
  configs: Record<number, TrackAdaptationConfig>,
  mode: InstrumentPracticeMode
): { visible: number[]; focus: number; resolvedMode: InstrumentPracticeMode } {
  if (score.tracks.length === 0) {
    return { visible: [], focus: 0, resolvedMode: mode };
  }

  const byRole = (role: InstrumentRole) =>
    score.tracks.filter((t) => configs[t.index]?.role === role).map((t) => t.index);

  if (mode === 'guitar') {
    const guitars = byRole('guitar');
    if (guitars.length > 0) {
      return { visible: guitars, focus: guitars[0], resolvedMode: 'guitar' };
    }
  }

  if (mode === 'drums') {
    const drums = byRole('drums');
    if (drums.length > 0) {
      return { visible: drums, focus: drums[0], resolvedMode: 'drums' };
    }
  }

  if (mode === 'all') {
    const all = score.tracks.map((t) => t.index);
    const bass = byRole('bass');
    const guitars = byRole('guitar');
    return { visible: all, focus: bass[0] ?? guitars[0] ?? all[0] ?? 0, resolvedMode: 'all' };
  }

  const bass = byRole('bass');
  if (bass.length > 0) {
    return { visible: [bass[0]], focus: bass[0], resolvedMode: 'bass' };
  }
  const guitars = byRole('guitar');
  if (guitars.length > 0) {
    return { visible: [guitars[0]], focus: guitars[0], resolvedMode: 'guitar' };
  }
  const drums = byRole('drums');
  if (drums.length > 0) {
    return { visible: [drums[0]], focus: drums[0], resolvedMode: 'drums' };
  }
  return { visible: [score.tracks[0].index], focus: score.tracks[0].index, resolvedMode: 'all' };
}

export interface TrackAdaptationConfig {
  role: InstrumentRole;
  clefChoice: ClefChoice;
  displayMode: DisplayMode;
  program: number;
  volume: number; // 0..1
  muted: boolean;
  solo: boolean;
}

export interface GmPresetOption {
  program: number;
  label: string;
  category: string;
}

export const GM_PRESETS: GmPresetOption[] = [
  { program: 33, label: 'Basse électrique (doigts)', category: 'Basse' },
  { program: 34, label: 'Basse électrique (médiator)', category: 'Basse' },
  { program: 35, label: 'Basse Fretless', category: 'Basse' },
  { program: 32, label: 'Contrebasse acoustique', category: 'Basse' },
  { program: 36, label: 'Slap Bass 1', category: 'Basse' },
  { program: 37, label: 'Slap Bass 2', category: 'Basse' },
  { program: 38, label: 'Synth Bass 1', category: 'Basse' },
  { program: 27, label: 'Guitare électrique (Clean)', category: 'Guitare' },
  { program: 29, label: 'Guitare Overdrive', category: 'Guitare' },
  { program: 30, label: 'Guitare Distorsion', category: 'Guitare' },
  { program: 25, label: 'Guitare acoustique (acier)', category: 'Guitare' },
  { program: 24, label: 'Guitare classique (nylon)', category: 'Guitare' },
  { program: 26, label: 'Guitare Jazz', category: 'Guitare' },
  { program: 28, label: 'Guitare Muted', category: 'Guitare' },
  { program: 0, label: 'Piano acoustique', category: 'Clavier' },
  { program: 4, label: 'Piano électrique', category: 'Clavier' },
  { program: 16, label: 'Orgue', category: 'Clavier' },
  { program: 53, label: 'Voix (Voice Oohs)', category: 'Chant' },
  { program: 52, label: 'Chœur (Choir Aahs)', category: 'Chant' },
  { program: 54, label: 'Synth Voice', category: 'Chant' },
  { program: 66, label: 'Saxophone ténor', category: 'Vents' },
  { program: 48, label: 'Ensemble cordes', category: 'Cordes' },
];

export const BASS_4_TUNING = [43, 38, 33, 28]; // G2, D2, A1, E1
export const BASS_5_TUNING = [43, 38, 33, 28, 23]; // G2, D2, A1, E1, B0
export const GUITAR_6_TUNING = [64, 59, 55, 50, 45, 40]; // E4, B3, G3, D3, A2, E2

export function getProgramLabel(program: number, isPercussion: boolean): string {
  if (isPercussion) return 'Batterie (GM Kit)';
  const match = GM_PRESETS.find((p) => p.program === program);
  if (match) return match.label;
  return `MIDI #${program + 1}`;
}

export function getShortInstrumentName(program: number, isPercussion: boolean): string {
  if (isPercussion) return 'Batterie';
  switch (program) {
    case 33:
      return 'Basse doigts';
    case 34:
      return 'Basse médiator';
    case 35:
      return 'Basse Fretless';
    case 32:
      return 'Contrebasse';
    case 36:
      return 'Slap Bass 1';
    case 37:
      return 'Slap Bass 2';
    case 38:
      return 'Synth Bass';
    case 27:
      return 'Guitare Clean';
    case 29:
      return 'Guitare Drive';
    case 30:
      return 'Guitare Disto';
    case 25:
      return 'Guitare Ac.';
    case 24:
      return 'Guitare Nylon';
    case 26:
      return 'Guitare Jazz';
    case 28:
      return 'Guitare Muted';
    case 0:
      return 'Piano';
    case 4:
      return 'Piano Élec.';
    case 16:
      return 'Orgue';
    case 53:
      return 'Chant (Oohs)';
    case 52:
      return 'Chœur';
    case 54:
      return 'Synth Voice';
    case 66:
      return 'Saxophone';
    case 48:
      return 'Cordes';
    default:
      return getProgramLabel(program, false);
  }
}

export function getRoleLabel(role: InstrumentRole): string {
  switch (role) {
    case 'bass':
      return 'Basse';
    case 'guitar':
      return 'Guitare';
    case 'piano_lh':
      return 'Piano (M.G.)';
    case 'piano_rh':
      return 'Piano (M.D.)';
    case 'vocals':
      return 'Chant';
    case 'drums':
      return 'Batterie';
    default:
      return 'Instrument';
  }
}

function getPitchStats(staff: alphaTab.model.Staff): { min: number; median: number; max: number } {
  const vals: number[] = [];
  for (const bar of staff.bars) {
    for (const voice of bar.voices) {
      for (const beat of voice.beats) {
        if (beat.isRest) continue;
        for (const note of beat.notes) {
          if (note.realValue > 0) {
            vals.push(note.realValue);
          }
        }
      }
    }
  }
  if (!vals.length) return { min: 48, median: 60, max: 72 };
  vals.sort((a, b) => a - b);
  return {
    min: vals[0],
    median: vals[Math.floor(vals.length / 2)],
    max: vals[vals.length - 1],
  };
}

export function detectInstrumentRole(track: alphaTab.model.Track): InstrumentRole {
  const staff = track.staves[0];
  if (!staff) return 'other';
  if (staff.isPercussion || track.playbackInfo.primaryChannel === 9) return 'drums';

  const name = track.name.toLowerCase();
  const program = track.playbackInfo.program;
  const stats = getPitchStats(staff);

  if (/bass|basse|stingray|precision|jazz\s*bass|contrabass|contrebasse/.test(name) || (program >= 32 && program <= 39)) {
    return 'bass';
  }
  if (/drum|batterie|perc|kit|snare|cymbal/.test(name)) {
    return 'drums';
  }
  if (/vocal|voice|chant|lead\s*vox|singer|mic|telefunken/.test(name)) {
    return 'vocals';
  }
  if (/guitar|guitare|telecaster|strat|les\s*paul|rickenbacker|gibson|fender/.test(name) || (program >= 24 && program <= 31)) {
    return 'guitar';
  }
  if (/piano|keys|clavier|synth|organ|rhodes/.test(name) || (program >= 0 && program <= 23)) {
    if (/\(lh\)|left\s*hand|main\s*gauche|basse\s*piano/.test(name) || stats.median < 54) {
      return 'piano_lh';
    }
    return 'piano_rh';
  }

  if (stats.max <= 55 && stats.min <= 36) return 'bass';
  if (stats.median < 52) return 'piano_lh';
  return 'other';
}

export function suggestFaithfulProgram(track: alphaTab.model.Track, role: InstrumentRole): number {
  const name = track.name.toLowerCase();
  const current = track.playbackInfo.program;

  if (role === 'vocals') {
    // MusicXML from Songsterr often exports Vocals as Tenor Sax (66); Voice Oohs (53) is far more faithful
    if (current === 66 || current === 0 || current === 65) {
      return 53;
    }
    return current;
  }

  if (role === 'bass') {
    if (/slap/.test(name)) return 36;
    if (/fretless/.test(name)) return 35;
    if (/pick|médiator/.test(name)) return 34;
    if (/acoustic|upright|contrebasse/.test(name)) return 32;
    if (/synth/.test(name)) return 38;
    if (current >= 32 && current <= 39) return current;
    return 33; // Electric Bass (finger)
  }

  if (role === 'guitar') {
    if (/nylon|classic|tc132/i.test(name) || current === 24) return 24;
    if (/distort|lead|solo|heavy|metal/.test(name)) return current >= 24 && current <= 31 ? current : 30;
    if (/overdrive|crunch/.test(name)) return 29;
    if (/clean|rickenbacker|chorus/.test(name)) return current >= 24 && current <= 31 ? current : 27;
    if (/acoustic|steel/.test(name)) return 25;
    if (current >= 24 && current <= 31) return current;
    return 27;
  }

  if (role === 'piano_lh' || role === 'piano_rh') {
    if (/electric|rhodes|ep/.test(name)) return 4;
    if (/organ|orgue/.test(name)) return 16;
    return current >= 0 && current <= 23 ? current : 0;
  }

  return current;
}

function hasValidTabCoordinates(staff: alphaTab.model.Staff): boolean {
  if (!staff.tuning || staff.tuning.length === 0) return false;
  let totalNotes = 0;
  let validTabNotes = 0;
  for (const bar of staff.bars) {
    for (const voice of bar.voices) {
      for (const beat of voice.beats) {
        if (beat.isRest) continue;
        for (const note of beat.notes) {
          totalNotes++;
          if (Number.isFinite(note.string) && note.string >= 1 && Number.isFinite(note.fret) && note.fret >= 0) {
            validTabNotes++;
          }
        }
      }
    }
  }
  return totalNotes > 0 && validTabNotes >= totalNotes * 0.6;
}

function computeBestStringFret(
  midi: number,
  tuningsTopToBottom: number[],
  anchorFret: number,
  usedStrings: Set<number>
): { string: number; fret: number } | null {
  const stringCount = tuningsTopToBottom.length;
  let bestScore = Infinity;
  let best: { string: number; fret: number } | null = null;

  for (let s = 1; s <= stringCount; s++) {
    if (usedStrings.has(s)) continue;
    const openMidi = tuningsTopToBottom[stringCount - s];
    const fret = midi - openMidi;
    if (fret < 0 || fret > 22) continue;

    // Ergonomic cost: stay near current hand position, prefer frets 0..12, slightly prefer open strings on low notes
    const distFromAnchor = fret === 0 ? Math.min(3, anchorFret * 0.5) : Math.abs(fret - anchorFret);
    const highFretPenalty = fret > 12 ? (fret - 12) * 2.2 : fret * 0.25;
    const score = distFromAnchor * 1.4 + highFretPenalty;

    if (score < bestScore) {
      bestScore = score;
      best = { string: s, fret };
    }
  }

  return best;
}

export function populateStringFrets(staff: alphaTab.model.Staff, tuningsTopToBottom: number[]): void {
  const stringCount = tuningsTopToBottom.length;
  staff.stringTuning = new alphaTab.model.Tuning('Custom', tuningsTopToBottom, false);

  let anchorFret = 3;
  const previousNoteByPitch = new Map<number, { string: number; fret: number }>();

  for (const bar of staff.bars) {
    for (const voice of bar.voices) {
      for (const beat of voice.beats) {
        if (beat.isRest) continue;
        const usedStrings = new Set<number>();
        // Sort notes low-to-high so lower pitches naturally map to lower strings first
        const playableNotes = [...beat.notes].sort((a, b) => a.realValue - b.realValue);

        for (const note of playableNotes) {
          if (note.isTieDestination && previousNoteByPitch.has(note.realValue)) {
            const prev = previousNoteByPitch.get(note.realValue)!;
            if (!usedStrings.has(prev.string)) {
              note.string = prev.string;
              note.fret = prev.fret;
              usedStrings.add(prev.string);
              continue;
            }
          }

          let chosen = computeBestStringFret(note.realValue, tuningsTopToBottom, anchorFret, usedStrings);
          if (!chosen) {
            // Octave shift fallback if note is outside instrument range
            const lowestOpen = tuningsTopToBottom[stringCount - 1];
            const highestPitch = tuningsTopToBottom[0] + 22;
            let shifted = note.realValue;
            while (shifted < lowestOpen) shifted += 12;
            while (shifted > highestPitch) shifted -= 12;
            chosen = computeBestStringFret(shifted, tuningsTopToBottom, anchorFret, usedStrings);
          }

          if (chosen) {
            note.string = chosen.string;
            note.fret = chosen.fret;
            usedStrings.add(chosen.string);
            previousNoteByPitch.set(note.realValue, chosen);
            if (chosen.fret > 0) {
              anchorFret = anchorFret * 0.55 + chosen.fret * 0.45;
            }
          }
        }
      }
    }
  }
}

function isHighOctaveGuitarCompanion(track: alphaTab.model.Track): boolean {
  const tuning = track.staves[0]?.tuning;
  if (!tuning || tuning.length < 6) return false;
  // Standard 6-string top-to-bottom is [64, 59, 55, 50, 45, 40].
  // Nashville / 12-string octave course tunes G3->G4 (67) and D3->D4 (62).
  return tuning[2] >= 65 && tuning[3] >= 60;
}

export function buildInitialAdaptations(score: alphaTab.model.Score): Record<number, TrackAdaptationConfig> {
  const configs: Record<number, TrackAdaptationConfig> = {};
  score.tracks.forEach((track) => {
    const role = detectInstrumentRole(track);
    const staff = track.staves[0];
    const program = suggestFaithfulProgram(track, role);
    const isStringedRole = role === 'bass' || role === 'guitar' || (staff?.isStringed && !staff?.isPercussion);

    // Studio mix balance: keep Bass punchy, main Acoustic Guitars warm, and 12-string octave courses subtle
    let defaultVolume = Math.min(1, Math.max(0, (track.playbackInfo.volume || 15) / 16));
    if (role === 'bass') defaultVolume = 0.96;
    else if (role === 'drums') defaultVolume = 0.85;
    else if (role === 'guitar') {
      if (isHighOctaveGuitarCompanion(track)) {
        defaultVolume = 0.56;
      } else {
        defaultVolume = program === 24 || program === 25 ? 0.88 : 0.76;
      }
    }
    else if (role === 'vocals') defaultVolume = 0.52;
    else if (role === 'piano_lh' || role === 'piano_rh') defaultVolume = 0.74;

    configs[track.index] = {
      role,
      clefChoice: 'auto',
      displayMode: isStringedRole ? 'both' : 'standard',
      program,
      volume: defaultVolume,
      muted: track.playbackInfo.isMute,
      solo: track.playbackInfo.isSolo,
    };
  });
  return configs;
}

export function applyAdaptationsToScore(
  score: alphaTab.model.Score,
  configs: Record<number, TrackAdaptationConfig>,
  settings: alphaTab.Settings
): void {
  const { AutomationType, Clef, Ottavia, TrackNameMode, TrackNameOrientation, TrackNamePolicy } =
    alphaTab.model;

  // Show the instrument name horizontally beside every staff on all systems
  score.stylesheet.singleTrackTrackNamePolicy = TrackNamePolicy.AllSystems;
  score.stylesheet.multiTrackTrackNamePolicy = TrackNamePolicy.AllSystems;
  score.stylesheet.firstSystemTrackNameMode = TrackNameMode.ShortName;
  score.stylesheet.otherSystemsTrackNameMode = TrackNameMode.ShortName;
  score.stylesheet.firstSystemTrackNameOrientation = TrackNameOrientation.Horizontal;
  score.stylesheet.otherSystemsTrackNameOrientation = TrackNameOrientation.Horizontal;

  let guitarBalanceToggle = -1;

  for (const track of score.tracks) {
    const cfg = configs[track.index];
    if (!cfg) continue;

    const isPercussion = Boolean(track.staves[0]?.isPercussion || cfg.role === 'drums');
    track.shortName = getShortInstrumentName(cfg.program, isPercussion);

    track.playbackInfo.program = cfg.program;
    track.playbackInfo.volume = Math.round(cfg.volume * 16);
    track.playbackInfo.isMute = cfg.muted;
    track.playbackInfo.isSolo = cfg.solo;

    // Ensure embedded MIDI program-change automations reflect chosen instrument & strums roll naturally
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        for (const voice of bar.voices) {
          for (const beat of voice.beats) {
            if (!isPercussion) {
              for (const auto of beat.automations) {
                if (auto.type === AutomationType.Instrument) {
                  auto.value = cfg.program;
                }
              }
            }
            if (beat.brushType !== alphaTab.model.BrushType.None && beat.brushDuration === 0) {
              beat.brushDuration = 55;
            }
          }
        }
      }
    }

    // Stereo field width: keep Bass/Drums/Vocals centered (8) and pan Guitars/Piano symmetrically
    if (cfg.role === 'guitar') {
      track.playbackInfo.balance = guitarBalanceToggle < 0 ? 5 : 11;
      guitarBalanceToggle *= -1;
    } else if (cfg.role === 'piano_lh') {
      track.playbackInfo.balance = 6;
    } else if (cfg.role === 'piano_rh') {
      track.playbackInfo.balance = 10;
    } else {
      track.playbackInfo.balance = 8;
    }

    for (const staff of track.staves) {
      if (staff.isPercussion || cfg.role === 'drums') {
        normalizePercussionTrack(track);
        staff.isPercussion = true;
        staff.standardNotationLineCount = 5;
        staff.showStandardNotation = true;
        staff.showTablature = false;
        for (const bar of staff.bars) {
          bar.clef = Clef.Neutral;
        }
        continue;
      }

      const stats = getPitchStats(staff);
      let targetClef = Clef.G2;
      let targetDispTransp = 0;

      if (cfg.clefChoice === 'F4') {
        targetClef = Clef.F4;
        targetDispTransp = cfg.role === 'bass' || stats.min < 36 ? -12 : 0;
      } else if (cfg.clefChoice === 'G2') {
        targetClef = Clef.G2;
        targetDispTransp = cfg.role === 'guitar' || cfg.role === 'bass' || stats.min < 45 ? -12 : 0;
      } else if (cfg.clefChoice === 'neutral') {
        targetClef = Clef.Neutral;
      } else {
        // Automatic faithful clef based on instrument role
        if (cfg.role === 'bass') {
          targetClef = Clef.F4;
          // Standard bass notation sounds 1 octave lower than written on bass clef
          targetDispTransp = stats.min < 36 ? -12 : 0;
        } else if (cfg.role === 'piano_lh') {
          targetClef = Clef.F4;
          targetDispTransp = stats.min < 36 ? -12 : 0;
        } else if (cfg.role === 'guitar') {
          targetClef = Clef.G2;
          // Standard guitar notation sounds 1 octave lower than written on treble clef
          targetDispTransp = stats.min < 55 ? -12 : 0;
        } else {
          targetClef = Clef.G2;
          targetDispTransp = 0;
        }
      }

      staff.displayTranspositionPitch = targetDispTransp;
      for (const bar of staff.bars) {
        bar.clef = targetClef;
        bar.clefOttava = Ottavia.Regular;
      }

      // Configure tuning & tablature if needed
      const wantsTab = cfg.displayMode === 'both' || cfg.displayMode === 'tab';
      const wantsStd = cfg.displayMode === 'both' || cfg.displayMode === 'standard';

      if (wantsTab) {
        if (!hasValidTabCoordinates(staff)) {
          const tuning =
            cfg.role === 'bass'
              ? stats.min < 28
                ? BASS_5_TUNING
                : BASS_4_TUNING
              : GUITAR_6_TUNING;
          populateStringFrets(staff, tuning);
        }
        staff.showTablature = true;
        staff.showStandardNotation = wantsStd;
      } else {
        staff.showTablature = false;
        staff.showStandardNotation = true;
      }
    }
  }

  score.finish(settings);
}
