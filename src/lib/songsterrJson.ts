/** Convert Songsterr JSON / Bass_Cours JSON export into rich MusicXML understood by alphaTab. */
export type Fraction = [number, number];

export interface SongsterrNote {
  fret?: number;
  string?: number;
  rest?: boolean;
  tie?: boolean;
  dead?: boolean;
  ghost?: boolean;
  accentuated?: number | boolean;
  staccato?: boolean;
  slide?: string | boolean;
  hp?: boolean;
  vibrato?: boolean;
  palmMute?: boolean;
  letRing?: boolean;
}

export interface SongsterrBeat {
  notes?: SongsterrNote[];
  duration?: Fraction;
  dots?: number;
  tuplet?: number;
  tupletStart?: boolean;
  tupletStop?: boolean;
  rest?: boolean;
  velocity?: string;
  palmMute?: boolean;
  letRing?: boolean;
  text?: { text?: string };
  chord?: { text?: string };
}

export interface SongsterrMeasure {
  voices?: Array<{ beats?: SongsterrBeat[] }>;
  signature?: [number, number];
  marker?: { text?: string };
  keySignature?: { accidentalCount?: number; mode?: string };
  repeatStart?: boolean;
  repeat?: number;
}

export type SongYoutubeVideoFeature = 'official' | 'backing' | 'solo' | 'alternative';

export interface SongYoutubeVideo {
  videoId: string;
  feature: SongYoutubeVideoFeature;
  label: string;
  title?: string;
  status?: string;
  points?: number;
  countries?: string[];
}

export interface SongsterrLyricLine {
  offset?: number;
  text?: string;
}

export interface SongsterrTrack {
  name?: string;
  instrument?: string;
  instrumentId?: number;
  volume?: number;
  balance?: number;
  capo?: number;
  twelveStringSound?: boolean;
  tuning?: number[];
  frets?: number;
  strings?: number;
  newLyrics?: SongsterrLyricLine[];
  automations?: {
    tempo?: Array<{ measure?: number; position?: number; bpm?: number }>;
  };
  measures?: SongsterrMeasure[];
}

export interface SongsterrExportFile {
  format: 'local-music-player.songsterr-import';
  version?: number;
  capturedAt?: string;
  sourceUrl?: string;
  song: {
    songId?: number;
    revisionId?: number;
    title: string;
    artist: string;
    tempoBpm: number;
    timeSignature: [number, number];
    tags?: string[];
    videos?: SongYoutubeVideo[];
  };
  tracks: SongsterrTrack[];
}

export function parseBarRange(barRange?: string): { startBar: number; endBar: number } | null {
  if (!barRange) return null;
  const m = barRange.match(/(\d+)\s*[–-]\s*(\d+)/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a >= 1 && b >= a) return { startBar: a, endBar: b };
  }
  const single = barRange.match(/(\d+)/);
  if (single) {
    const n = Number(single[1]);
    if (n >= 1) return { startBar: n, endBar: n };
  }
  return null;
}

/**
 * Slices ALL tracks (bass, drums, guitars, keys, vocals) of a SongsterrExportFile
 * to the 1-indexed inclusive range [startBar, endBar], carrying forward active
 * time signature so odd-meter songs like Money (7/4) stay exact.
 */
export function sliceSongsterrJsonToBars(
  source: SongsterrExportFile,
  startBar: number,
  endBar: number,
  maxTracks = 6
): SongsterrExportFile | null {
  const sIdx = Math.max(0, startBar - 1);
  const eIdx = Math.max(sIdx + 1, endBar);
  if (!Array.isArray(source.tracks) || source.tracks.length === 0) return null;

  // Keep bass, drums, vocals, and up to a few main harmonic instruments so alphaTab renders cleanly & fast
  const noteCountOf = (t: SongsterrTrack) =>
    (t.measures ?? []).reduce(
      (acc, m) =>
        acc +
        (m.voices?.[0]?.beats ?? []).reduce(
          (bAcc, b) =>
            bAcc +
            (b.notes ?? []).filter(
              (n) => n && !n.rest && typeof n.fret === 'number'
            ).length,
          0
        ),
      0
    );

  const scoreTrack = (t: SongsterrTrack) => {
    const id = t.instrumentId ?? -1;
    const text = `${t.instrument ?? ''} ${t.name ?? ''}`;
    if (id >= 33 && id <= 37) {
      const is4Str = t.tuning?.length === 4;
      return 100000 + (is4Str ? 10000 : 0) + noteCountOf(t);
    }
    if ((id >= 32 && id <= 39) || /bass|basse|stingray/i.test(text)) {
      return 50000 + noteCountOf(t);
    }
    if (trackIsDrums(t)) return 40000;
    if (/vocal|voice|chant|lead|melody/i.test(text)) return 30000;
    if ((id >= 0 && id <= 31) || /guitar|guitare|piano|key|organ|clav|synth/i.test(text)) return 20000;
    return 10000;
  };

  // Deduplicate keeping at least 1 real bass + 1 drums + harmonic highlights
  const ranked = [...source.tracks]
    .filter((t) => Array.isArray(t.measures) && t.measures.length > sIdx)
    .sort((a, b) => scoreTrack(b) - scoreTrack(a));

  // Keep up to maxTracks, guaranteeing best bass track and drums if present
  const picked: SongsterrTrack[] = [];
  const used = new Set<SongsterrTrack>();
  const firstBass = ranked.find((t) => trackIsBass(t));
  if (firstBass) { picked.push(firstBass); used.add(firstBass); }
  const firstDrums = ranked.find((t) => !used.has(t) && trackIsDrums(t));
  if (firstDrums) { picked.push(firstDrums); used.add(firstDrums); }
  for (const t of ranked) {
    if (picked.length >= maxTracks) break;
    if (!used.has(t)) { picked.push(t); used.add(t); }
  }
  if (picked.length === 0) return null;

  let effectiveSig: [number, number] = source.song.timeSignature ?? [4, 4];
  const refMeasures = picked[0].measures ?? [];
  for (let i = 0; i <= Math.min(sIdx, refMeasures.length - 1); i++) {
    const sig = refMeasures[i]?.signature;
    if (Array.isArray(sig) && sig.length === 2) {
      effectiveSig = [sig[0], sig[1]];
    }
  }

  const slicedTracks: SongsterrTrack[] = picked.map((t) => {
    const ms = t.measures ?? [];
    const slice = ms.slice(sIdx, Math.min(eIdx, ms.length)).map((m, idx) => {
      if (idx === 0) {
        return {
          ...m,
          signature: m.signature ?? effectiveSig,
          repeatStart: false,
          repeat: undefined,
        };
      }
      return { ...m, repeatStart: false, repeat: undefined };
    });
    return {
      ...t,
      newLyrics: undefined,
      measures: slice,
    };
  });

  if (slicedTracks[0].measures!.length === 0) return null;

  return {
    ...source,
    song: {
      ...source.song,
      title: `${source.song.title} (m.${startBar}–${endBar})`,
      timeSignature: effectiveSig,
    },
    tracks: slicedTracks,
  };
}

const DIV = 960;

const esc = (v: unknown) =>
  String(v ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]!));

function ticksOf(f?: Fraction): number {
  return Array.isArray(f) && f[1] ? Math.max(1, Math.round((f[0] / f[1]) * DIV * 4)) : DIV;
}

function resolveNoteTypeAndTuplet(ticks: number, dots = 0, explicitTuplet?: number): {
  type: string;
  tuplet?: { actual: number; normal: number };
} {
  const dotFactor = 1 + (dots > 0 ? 0.5 : 0) + (dots > 1 ? 0.25 : 0);
  const base = ticks / dotFactor;

  const standardTypes: Array<[number, string]> = [
    [3840, 'whole'],
    [1920, 'half'],
    [960, 'quarter'],
    [480, 'eighth'],
    [240, '16th'],
    [120, '32nd'],
    [60, '64th'],
  ];

  // Check exact standard duration first
  for (const [val, label] of standardTypes) {
    if (Math.abs(base - val) <= 2) {
      return { type: label };
    }
  }

  // Check tuplets (e.g. 3:2 triplets, 5:4 quintuplets, 6:4 sextuplets)
  const candidates = explicitTuplet && explicitTuplet > 1 ? [explicitTuplet] : [3, 5, 6, 7];
  for (const actual of candidates) {
    const normal = actual === 3 ? 2 : actual === 5 || actual === 6 || actual === 7 ? 4 : actual - 1;
    const expanded = (base * actual) / normal;
    for (const [val, label] of standardTypes) {
      if (Math.abs(expanded - val) <= 3) {
        return { type: label, tuplet: { actual, normal } };
      }
    }
  }

  // Closest fallback
  let bestLabel = 'quarter';
  let bestDiff = Infinity;
  for (const [val, label] of standardTypes) {
    const d = Math.abs(base - val);
    if (d < bestDiff) {
      bestDiff = d;
      bestLabel = label;
    }
  }
  return { type: bestLabel };
}

function pitch(midi: number): string {
  const steps = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
  const alter = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0][midi % 12];
  return `<pitch><step>${steps[midi % 12]}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${
    Math.floor(midi / 12) - 1
  }</octave></pitch>`;
}

function gmDrum(note: SongsterrNote): number {
  return Math.max(0, Math.min(127, Math.round(note.fret ?? (note.string === -1 ? 49 : 38))));
}

function getDrumDisplaySpec(midi: number): { step: string; octave: number; notehead?: string } {
  switch (midi) {
    case 35: // Acoustic Kick
      return { step: 'E', octave: 4 };
    case 36: // Bass Drum / Kick
      return { step: 'F', octave: 4 };
    case 44: // Pedal Hi-Hat
      return { step: 'D', octave: 4, notehead: 'x' };
    case 41: // Low Floor Tom
    case 43: // High Floor Tom
      return { step: 'G', octave: 4 };
    case 45: // Low Tom
      return { step: 'A', octave: 4 };
    case 47: // Low-Mid Tom
      return { step: 'B', octave: 4 };
    case 37: // Side Stick / Rimshot
      return { step: 'C', octave: 5, notehead: 'x' };
    case 91: // Snare rimshot
      return { step: 'C', octave: 5, notehead: 'diamond' };
    case 38: // Acoustic Snare
    case 40: // Electric Snare
      return { step: 'C', octave: 5 };
    case 48: // Hi-Mid Tom
      return { step: 'D', octave: 5 };
    case 50: // High Tom
      return { step: 'E', octave: 5 };
    case 51: // Ride Cymbal 1
    case 59: // Ride Cymbal 2
    case 93: // Songsterr Ride edge
    case 94: // Songsterr Ride choke
      return { step: 'F', octave: 5, notehead: 'x' };
    case 53: // Ride Bell
      return { step: 'F', octave: 5, notehead: 'diamond' };
    case 56: // Cowbell
      return { step: 'F', octave: 5, notehead: 'triangle' };
    case 31: // Drumsticks
    case 42: // Closed Hi-Hat
    case 57: // Crash Cymbal 2
    case 98: // Crash medium
      return { step: 'G', octave: 5, notehead: 'x' };
    case 46: // Open Hi-Hat
    case 92: // Half-open Hi-Hat
      return { step: 'G', octave: 5, notehead: 'circle-x' };
    case 49: // Crash Cymbal 1
    case 55: // Splash Cymbal
    case 95:
    case 97:
      return { step: 'A', octave: 5, notehead: 'x' };
    case 52: // Chinese Cymbal
    case 96:
      return { step: 'B', octave: 5, notehead: 'x' };
    default:
      return midi >= 49
        ? { step: 'G', octave: 5, notehead: 'x' }
        : midi <= 36
        ? { step: 'F', octave: 4 }
        : { step: 'C', octave: 5 };
  }
}

function trackIsDrums(t: SongsterrTrack): boolean {
  return t.instrumentId === 1024 || /drum|batterie|percussion/i.test(`${t.instrument ?? ''} ${t.name ?? ''}`);
}

function trackIsBass(t: SongsterrTrack): boolean {
  return (
    /bass|basse/i.test(`${t.instrument ?? ''} ${t.name ?? ''}`) ||
    (t.instrumentId !== undefined && t.instrumentId >= 32 && t.instrumentId <= 39)
  );
}

function trackIsGuitar(t: SongsterrTrack): boolean {
  return (
    /guitar|guitare|telecaster|strat|rickenbacker|gibson/i.test(`${t.instrument ?? ''} ${t.name ?? ''}`) ||
    (t.instrumentId !== undefined && t.instrumentId >= 24 && t.instrumentId <= 31)
  );
}

function trackIsPianoLh(t: SongsterrTrack): boolean {
  return /piano.*lh|left\s*hand|main\s*gauche/i.test(`${t.instrument ?? ''} ${t.name ?? ''}`);
}

function velocityToDynamicsTag(velocity?: string): string {
  if (!velocity) return '';
  const clean = velocity.toLowerCase().trim();
  if (['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'].includes(clean)) {
    return `<direction><direction-type><dynamics><${clean}/></dynamics></direction-type></direction>`;
  }
  return '';
}

function resolveSlideKind(slide?: string | boolean): 'shift' | 'legato' | null {
  if (!slide) return null;
  if (typeof slide === 'string') {
    const s = slide.toLowerCase();
    if (s.includes('legato')) return 'legato';
    return 'shift';
  }
  return 'shift';
}

function renderNote(
  n: SongsterrNote,
  beat: SongsterrBeat,
  track: SongsterrTrack,
  partId: string,
  drum: boolean,
  isStringed: boolean,
  chord: boolean,
  voiceNumber: number,
  tieStart: boolean,
  slideStopNumber: number | null,
  slideStartNumber: number | null,
  nextFretOnString?: number
): string {
  const ticks = ticksOf(beat.duration);
  let content = '<rest/>';
  const stringCount = track.tuning?.length ?? 0;
  let drumHead: string | undefined;

  if (!n.rest && drum) {
    const midi = gmDrum(n);
    const spec = getDrumDisplaySpec(midi);
    drumHead = spec.notehead;
    content = `<unpitched><display-step>${spec.step}</display-step><display-octave>${spec.octave}</display-octave></unpitched><instrument id="${partId}-I${midi}"/>`;
  } else if (!n.rest) {
    const str = Math.round(n.string ?? 0);
    const open = track.tuning?.[str] ?? 40;
    content = pitch(Math.max(0, Math.min(127, open + (n.fret ?? 0))));
  }

  const dots = Math.max(0, Math.min(2, beat.dots ?? 0));
  const { type, tuplet } = resolveNoteTypeAndTuplet(ticks, dots, beat.tuplet);

  const tieElements: string[] = [];
  const tiedNotations: string[] = [];
  if (n.tie) {
    tieElements.push('<tie type="stop"/>');
    tiedNotations.push('<tied type="stop"/>');
  }
  if (tieStart) {
    tieElements.push('<tie type="start"/>');
    tiedNotations.push('<tied type="start"/>');
  }
  const hasLetRing = !n.rest && !drum && Boolean(n.letRing || beat.letRing);
  if (hasLetRing) {
    tiedNotations.push('<tied type="let-ring"/>');
  }

  const notehead = n.dead
    ? '<notehead>x</notehead>'
    : n.ghost
    ? '<notehead>parentheses</notehead>'
    : drumHead
    ? `<notehead>${drumHead}</notehead>`
    : '';
  const articulations = `${n.staccato ? '<staccato/>' : ''}${n.accentuated ? '<accent/>' : ''}`;

  let technical = '';
  if (!n.rest && !drum && isStringed) {
    if (stringCount > 0 && Number.isFinite(n.string) && Number.isFinite(n.fret)) {
      const xmlString = Math.max(1, Math.min(stringCount, Math.round(n.string!) + 1));
      const xmlFret = Math.max(0, Math.round(n.fret!));
      technical += `<string>${xmlString}</string><fret>${xmlFret}</fret>`;
    }
    if (n.hp) {
      const isPullOff =
        nextFretOnString !== undefined && Number.isFinite(n.fret) && nextFretOnString < n.fret!;
      technical += isPullOff
        ? '<pull-off type="start" number="1">P</pull-off>'
        : '<hammer-on type="start" number="1">H</hammer-on>';
    }
    if (n.vibrato) {
      // alphaTab's MusicXML importer maps <smear/> to note.vibrato (slight vibrato playback + wave)
      technical += '<smear/>';
    }
  }

  const slideElements: string[] = [];
  if (!n.rest && !drum) {
    if (slideStopNumber !== null) {
      slideElements.push(`<slide type="stop" number="${slideStopNumber}"/>`);
    }
    if (slideStartNumber !== null) {
      slideElements.push(`<slide type="start" line-type="solid" number="${slideStartNumber}"/>`);
    }
  }

  const notationsInner = [
    ...tiedNotations,
    ...slideElements,
    articulations ? `<articulations>${articulations}</articulations>` : '',
    technical ? `<technical>${technical}</technical>` : '',
  ]
    .filter(Boolean)
    .join('');

  const hasPalmMute = !n.rest && !drum && Boolean(n.palmMute || beat.palmMute);
  const playTag = hasPalmMute ? '<play><mute>palm</mute></play>' : '';

  const timeMod = tuplet
    ? `<time-modification><actual-notes>${tuplet.actual}</actual-notes><normal-notes>${tuplet.normal}</normal-notes></time-modification>`
    : '';

  return `<note>${chord ? '<chord/>' : ''}${content}<duration>${ticks}</duration>${tieElements.join('')}<voice>${voiceNumber}</voice><type>${type}</type>${'<dot/>'.repeat(
    dots
  )}${timeMod}${notehead}${notationsInner ? `<notations>${notationsInner}</notations>` : ''}${playTag}</note>`;
}

export function songsterrJsonToMusicXml(raw: unknown): string {
  const data = raw as SongsterrExportFile;
  if (
    data?.format !== 'local-music-player.songsterr-import' ||
    !Array.isArray(data.tracks) ||
    data.tracks.length === 0
  ) {
    throw new Error('Format JSON non reconnu : local-music-player.songsterr-import attendu.');
  }

  const measureCount = Math.max(...data.tracks.map((t) => t.measures?.length ?? 0));
  if (!measureCount) throw new Error('Le fichier ne contient aucune mesure.');

  let partList = '';
  let parts = '';

  // Map tempo changes by measure index from tracks' automations
  const tempoByMeasure = new Map<number, number>();
  for (const t of data.tracks) {
    for (const tc of t.automations?.tempo ?? []) {
      if (typeof tc.measure === 'number' && typeof tc.bpm === 'number' && tc.bpm > 10) {
        if (!tempoByMeasure.has(tc.measure)) {
          tempoByMeasure.set(tc.measure, Math.round(tc.bpm));
        }
      }
    }
  }
  const initialTempo = tempoByMeasure.get(0) ?? data.song?.tempoBpm ?? 120;

  // Assign clean non-conflicting MIDI channels (skipping channel 10 / index 9 reserved for drums)
  const melodicChannels = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16];
  let melodicCursor = 0;

  data.tracks.forEach((track, ti) => {
    const id = `P${ti + 1}`;
    const drum = trackIsDrums(track);
    const bass = trackIsBass(track);
    const guitar = trackIsGuitar(track);
    const pianoLh = trackIsPianoLh(track);
    const isVocals = /vocal|voice|chant|sing|telefunken/i.test(`${track.instrument ?? ''} ${track.name ?? ''}`);
    const isStringed = !drum && !isVocals && !pianoLh && (bass || guitar) && (track.tuning?.length ?? 0) > 0;
    const midiProgram = isVocals ? 54 : Math.max(1, Math.min(128, (track.instrumentId ?? 0) + 1));

    const drumNotes = drum
      ? [
          ...new Set(
            (track.measures ?? []).flatMap((m) =>
              (m.voices ?? []).flatMap((v) =>
                (v.beats ?? []).flatMap((b) => (b.notes ?? []).filter((n) => !n.rest).map(gmDrum))
              )
            )
          ),
        ]
      : [];

    partList += `<score-part id="${id}"><part-name>${esc(track.name ?? `Track ${ti + 1}`)}</part-name>`;
    if (drum) {
      drumNotes.forEach((n) => {
        partList += `<score-instrument id="${id}-I${n}"><instrument-name>Percussion ${n}</instrument-name></score-instrument>`;
      });
      drumNotes.forEach((n) => {
        partList += `<midi-instrument id="${id}-I${n}"><midi-channel>10</midi-channel><midi-unpitched>${
          n + 1
        }</midi-unpitched></midi-instrument>`;
      });
    } else {
      const ch = melodicChannels[melodicCursor % melodicChannels.length];
      melodicCursor++;
      const volPercent = Math.max(20, Math.min(100, Math.round((track.volume ?? 1) * 90)));
      partList += `<score-instrument id="${id}-I1"><instrument-name>${esc(
        track.instrument ?? track.name ?? 'Instrument'
      )}</instrument-name></score-instrument><midi-instrument id="${id}-I1"><midi-channel>${ch}</midi-channel><midi-program>${midiProgram}</midi-program><volume>${volPercent}</volume></midi-instrument>`;
    }
    partList += `</score-part>`;

    // Pre-scan ALL voices per track to pair ties, slides, and hammer-on / pull-off directions
    interface BeatMeta {
      beat: SongsterrBeat;
      tieNextKeys: Set<string>;
      slideStopByString: Map<number, number>;
      slideStartByString: Map<number, number>;
      nextFretByString: Map<number, number>;
    }
    const maxVoices = Math.max(1, ...(track.measures ?? []).map((m) => m.voices?.length ?? 0));
    const voiceMetaByMeasure: BeatMeta[][][] = [];
    for (let mi = 0; mi < measureCount; mi++) {
      const m = track.measures?.[mi];
      const perVoice: BeatMeta[][] = [];
      for (let vi = 0; vi < maxVoices; vi++) {
        const beats = m?.voices?.[vi]?.beats ?? [];
        perVoice.push(
          beats.map((b) => ({
            beat: b,
            tieNextKeys: new Set<string>(),
            slideStopByString: new Map<number, number>(),
            slideStartByString: new Map<number, number>(),
            nextFretByString: new Map<number, number>(),
          }))
        );
      }
      voiceMetaByMeasure.push(perVoice);
    }

    for (let vi = 0; vi < maxVoices; vi++) {
      let prevItem: BeatMeta | null = null;
      // Map stringIdx -> MusicXML slide number currently open (from a previous beat only)
      const pendingSlideNumByString = new Map<number, number>();
      let slideSeq = 0;
      for (let mi = 0; mi < measureCount; mi++) {
        for (const item of voiceMetaByMeasure[mi][vi]) {
          if (!item.beat.rest) {
            const notes = item.beat.notes ?? [];
            // First close any pending slides & ties from strictly earlier beats
            for (const note of notes) {
              if (note.rest) continue;
              const strIdx = Math.round(note.string ?? 0);
              const fretVal = Math.round(note.fret ?? 0);
              if (note.tie && prevItem) {
                prevItem.tieNextKeys.add(`${strIdx}:${fretVal}`);
              }
              if (prevItem && Number.isFinite(note.fret)) {
                prevItem.nextFretByString.set(strIdx, fretVal);
              }
              const openNum = pendingSlideNumByString.get(strIdx);
              if (openNum !== undefined) {
                item.slideStopByString.set(strIdx, openNum);
                pendingSlideNumByString.delete(strIdx);
              }
            }
            // Then open new slides for strictly subsequent beats
            for (const note of notes) {
              if (note.rest) continue;
              const strIdx = Math.round(note.string ?? 0);
              if (resolveSlideKind(note.slide) && !item.slideStartByString.has(strIdx)) {
                const slideNum = (slideSeq % 6) + 1;
                slideSeq++;
                item.slideStartByString.set(strIdx, slideNum);
                pendingSlideNumByString.set(strIdx, slideNum);
              }
            }
            prevItem = item;
          }
        }
      }
    }

    let measuresXml = '';
    let prevSig: [number, number] | null = null;
    let prevFifths = 0;

    for (let mi = 0; mi < measureCount; mi++) {
      const m = track.measures?.[mi] ?? { voices: [{ beats: [] }] };
      const sig: [number, number] = m.signature ?? prevSig ?? data.song?.timeSignature ?? [4, 4];
      const fifths = m.keySignature?.accidentalCount ?? prevFifths;
      let content = '';

      if (m.marker?.text) {
        content += `<direction placement="above"><direction-type><rehearsal>${esc(
          m.marker.text
        )}</rehearsal></direction-type></direction>`;
      }

      const needAttrs =
        mi === 0 ||
        !prevSig ||
        sig[0] !== prevSig[0] ||
        sig[1] !== prevSig[1] ||
        fifths !== prevFifths;

      if (needAttrs) {
        content += '<attributes>';
        if (mi === 0) {
          content += `<divisions>${DIV}</divisions>`;
        }
        if (mi === 0 || fifths !== prevFifths) {
          content += `<key><fifths>${fifths}</fifths></key>`;
        }
        if (mi === 0 || !prevSig || sig[0] !== prevSig[0] || sig[1] !== prevSig[1]) {
          content += `<time><beats>${sig[0]}</beats><beat-type>${sig[1]}</beat-type></time>`;
        }
        if (mi === 0) {
          const clefSign = drum ? 'percussion' : bass || pianoLh ? 'F' : 'G';
          const clefLine = drum ? 2 : bass || pianoLh ? 4 : 2;
          content += `<clef><sign>${clefSign}</sign><line>${clefLine}</line></clef>`;
          if (isStringed && track.tuning && track.tuning.length > 0) {
            const tuningLines = [...track.tuning]
              .reverse()
              .map((midi, idx) => {
                const steps = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
                const alter = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0][midi % 12];
                const oct = Math.floor(midi / 12) - 1;
                return `<staff-tuning line="${idx + 1}"><tuning-step>${steps[midi % 12]}</tuning-step>${
                  alter ? `<tuning-alter>${alter}</tuning-alter>` : ''
                }<tuning-octave>${oct}</tuning-octave></staff-tuning>`;
              })
              .join('');
            content += `<staff-details><staff-lines>${track.tuning.length}</staff-lines>${tuningLines}</staff-details>`;
          }
        }
        content += '</attributes>';
      }

      if (ti === 0 && (mi === 0 || (tempoByMeasure.has(mi) && mi > 0))) {
        const bpm = mi === 0 ? initialTempo : tempoByMeasure.get(mi)!;
        content += `<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
      }

      prevSig = sig;
      prevFifths = fifths;

      const voices = m.voices?.length ? m.voices : [{ beats: [] }];
      voices.forEach((voice, vi) => {
        if (vi > 0) {
          content += `<backup><duration>${Math.round((sig[0] / sig[1]) * 4 * DIV)}</duration></backup>`;
        }
        const beats = voice.beats ?? [];
        beats.forEach((beat, bi) => {
          if (vi === 0 && beat.velocity) {
            content += velocityToDynamicsTag(beat.velocity);
          }
          const meta = voiceMetaByMeasure[mi]?.[vi]?.[bi];
          const notes = beat.notes?.length ? beat.notes : [{ rest: true }];
          notes.forEach((note, ni) => {
            const strIdx = Math.round(note.string ?? 0);
            const fretVal = Math.round(note.fret ?? 0);
            const isTieStart = Boolean(meta?.tieNextKeys.has(`${strIdx}:${fretVal}`));
            const slideStopNum = meta?.slideStopByString.get(strIdx) ?? null;
            const slideStartNum = meta?.slideStartByString.get(strIdx) ?? null;
            const nextFret = meta?.nextFretByString.get(strIdx);
            content += renderNote(
              note,
              beat,
              track,
              id,
              drum,
              isStringed,
              ni > 0,
              vi + 1,
              isTieStart,
              slideStopNum,
              slideStartNum,
              nextFret
            );
          });
        });
      });

      measuresXml += `<measure number="${mi + 1}">${content}</measure>`;
    }

    parts += `<part id="${id}">${measuresXml}</part>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>${esc(
    data.song?.title ?? 'Imported song'
  )}</work-title></work><identification><creator type="composer">${esc(
    data.song?.artist ?? ''
  )}</creator><encoding><software>Bass_Cours HAR Converter</software></encoding></identification><part-list>${partList}</part-list>${parts}</score-partwise>`;
}
