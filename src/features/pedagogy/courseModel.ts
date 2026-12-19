export type VerificationStatus =
  | 'http_200_verifie'
  | 'oembed_youtube_verifie'
  | 'non_verifie_auto';

export type TabKind = 'ascii_tab' | 'external_instruction' | 'none';
export type SessionType = 'practice' | 'theory' | 'assessment';

export interface CourseResource {
  titre: string;
  auteur: string;
  url: string;
  verificationStatus: VerificationStatus;
  verificationNote: string;
}

export interface CourseExercise {
  nom: string;
  description: string;
  tablature: string | null;
  noteTab: string | null;
  tabKind: TabKind;
  tempoDepart: number | null;
  paliers: number[];
  originalPaliers?: number[];
  repetitions: string;
  critereReussite: string;
}

export interface CourseWarmupItem {
  nom: string;
  contenu: string;
  duree?: string;
}

export interface CourseCommonError {
  erreur: string;
  solution: string;
}

export interface CourseSession {
  id: string;
  titre: string;
  estFacultative: boolean;
  sessionType: SessionType;
  dureeMin: number;
  repartition: Record<string, string> | null;
  objectif: string;
  competence: string;
  explication: string;
  positionMains: string;
  rappelSecurite: string | null;
  echauffement: CourseWarmupItem[];
  exercices: CourseExercise[];
  tempoDepart: number | null;
  paliersSeance: number[];
  originalPaliersSeance?: number[];
  erreursFrequentes: CourseCommonError[];
  criteresReussite: string[];
  application: string;
  variantes: {
    facile: string;
    normale: string;
    difficile: string;
  };
  ressource: CourseResource | null;
}

export interface CourseSongInfo {
  nom: string;
  categorie?: string;
  type?: string;
  confiance_tab?: string;
  note?: string;
  courseHarSongIds?: number[];
  [key: string]: unknown;
}

export const COURSE_HAR_PACK_PATH = 'assets/aistudio/musique_cours_23333b3d.txt';

export const COURSE_HAR_SONGS: Record<
  number,
  { title: string; artist: string; style: string; weekLabel: string }
> = {
  10586: { title: 'Billie Jean', artist: 'Michael Jackson', style: 'Funk / Soul', weekLabel: 'S05–S06' },
  29553: { title: 'Superstition', artist: 'Stevie Wonder', style: 'Funk / Soul', weekLabel: 'S16' },
  23836: { title: 'Higher Ground', artist: 'Red Hot Chili Peppers', style: 'Funk / Soul', weekLabel: 'S17' },
  12: { title: "Can't Stop", artist: 'Red Hot Chili Peppers', style: 'Rock Alternatif', weekLabel: 'S18' },
  498002: { title: 'Lovely Day', artist: 'Bill Withers', style: 'Funk / Soul', weekLabel: 'S21' },
  83791: { title: 'Around The World', artist: 'Daft Punk', style: 'Pop / Indie', weekLabel: 'S22' },
  4942: { title: 'Good Times', artist: 'Chic', style: 'Funk / Soul', weekLabel: 'S23' },
  577814: { title: 'Chan Chan', artist: 'Buena Vista Social Club', style: 'Jazz / Blues', weekLabel: 'S23' },
  11430: { title: 'Hysteria', artist: 'Muse', style: 'Rock Alternatif', weekLabel: 'S24' },
  391454: { title: 'Virtual Insanity', artist: 'Jamiroquai', style: 'Funk / Soul', weekLabel: 'S25' },
};

const FILLER_TAB_REGEX =
  /^(selon le besoin|libre|selon le point faible|riff déjà appris|ligne ci-dessus|supports des tests|morceau au choix|à composer par l'élève|à remplir par l'élève|cellule de s\d+|composition de l'élève|reprendre la tablature.*|pratique sur songsterr.*|à produire par l'élève.*|aucune|n\/a|-)$/i;

/**
 * Determines whether a raw tablature string should be displayed as a text reference.
 * Playable ASCII tabs already open cleanly in alphaTab, and generic filler labels add noise.
 */
export function shouldDisplayTextReference(
  tabKind: TabKind,
  tablature: string | null | undefined,
  isPlayable: boolean
): boolean {
  if (!tablature) return false;
  if (isPlayable || tabKind === 'ascii_tab') return false;
  const trimmed = tablature.trim();
  if (trimmed.length < 8) return false;
  if (FILLER_TAB_REGEX.test(trimmed)) return false;
  return true;
}

export interface CourseWeek {
  semaine: number;
  mois: number;
  titre: string;
  theme: string;
  objectifsSemaine: string[];
  competencesSemaine: string[];
  morceau: CourseSongInfo | null;
  enregistrementHebdo: string;
  seances: CourseSession[];
  seanceFacultative: CourseSession | null;
}

export interface CourseDatasetStats {
  weeks: number;
  obligatorySessions: number;
  optionalSessions: number;
  exercises: number;
  dedupedExercises: number;
  fixedTabs: number;
  fixedBpms: number;
  resourcesVerifiedHttp200: number;
  resourcesVerifiedYouTube: number;
  resourcesUnverifiedAuto: number;
}

export interface CourseDataset {
  format: 'basscours.parcours-basse';
  version: number;
  metadata: {
    title: string;
    sourceRepo: string;
    sourceBranch: string;
    verificationDate: string;
    licenceNote: string;
    excludedContent: string[];
    stats: CourseDatasetStats;
    auditFixesCount: number;
    auditFixesSample: string[];
  };
  weeks: CourseWeek[];
}

export interface ActiveCourseExerciseContext {
  weekNum: number;
  weekTitle: string;
  sessionId: string;
  sessionTitle: string;
  exerciseName: string;
  description: string;
  tablature: string | null;
  noteTab: string | null;
  repetitions: string;
  critereReussite: string;
  paliers: number[];
  activeBpm: number;
  rappelSecurite: string | null;
  positionMains: string;
  alphaTex: string;
}

export const VERIFICATION_LABELS: Record<
  VerificationStatus,
  { short: string; detail: string; tone: 'verified' | 'warning' }
> = {
  http_200_verifie: {
    short: 'Vérifié HTTP 200',
    detail: 'Page contrôlée accessible (HTTP 200)',
    tone: 'verified',
  },
  oembed_youtube_verifie: {
    short: 'Vérifié YouTube',
    detail: 'Lien vidéo confirmé via oEmbed YouTube',
    tone: 'verified',
  },
  non_verifie_auto: {
    short: 'Non vérifié auto',
    detail: 'À contrôler manuellement (lien issu de l’index source)',
    tone: 'warning',
  },
};

export const SESSION_TYPE_LABELS: Record<SessionType, string> = {
  practice: 'Pratique',
  theory: 'Théorie',
  assessment: 'Bilan',
};

const REPART_LABELS: Record<string, string> = {
  echauffement: 'Échauffement',
  explication_et_mise_en_place: 'Explication & mise en place',
  explication: 'Explication',
  exercices: 'Exercices',
  application: 'Application',
  enregistrement_et_bilan: 'Enregistrement & bilan',
  enregistrement: 'Enregistrement',
  theorie: 'Théorie',
  theorie_dorien: 'Théorie (dorien)',
  theorie_AABA: 'Théorie (AABA)',
  morceau: 'Morceau',
  oreille: 'Oreille',
  composition: 'Composition',
  lecture: 'Lecture',
  bilan: 'Bilan',
  bilan_mois: 'Bilan du mois',
  bilan_ecrit: 'Bilan écrit',
};

export function formatRepartitionKey(key: string): string {
  if (REPART_LABELS[key]) return REPART_LABELS[key];
  const cleaned = key.replace(/_/g, ' ');
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Safely converts a clean single-system 4-string ASCII bass tab (G/D/A/E)
 * into playable AlphaTex for alphaTab.
 * Returns null if the tab is ambiguous, multi-system, or contains no numeric frets,
 * so the app never invents musical notes.
 */
export function asciiTabToAlphaTex(
  tablature: string | null | undefined,
  title: string,
  bpm: number | null | undefined
): string | null {
  if (!tablature) return null;

  const rawLines = tablature
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);

  // Extract strictly one 4-line G/D/A/E block
  const stringMap = new Map<string, string[]>();
  const order: Array<'G' | 'D' | 'A' | 'E'> = ['G', 'D', 'A', 'E'];

  for (const line of rawLines) {
    const match = line.match(/^\s*([GDAE])\s*\|(.*)$/);
    if (!match) continue;
    const key = match[1];
    // Reject multi-system tabs (repeated G/D/A/E blocks) to avoid truncating content
    if (stringMap.has(key)) return null;
    stringMap.set(key, [match[2]]);
  }

  if (order.some((s) => !stringMap.has(s))) return null;

  // Strip trailing bar pipe if present and split into aligned bar segments
  const splitBars = (raw: string): string[] => {
    let body = raw.replace(/\s+$/, '');
    if (body.endsWith('|')) body = body.slice(0, -1);
    return body.split('|');
  };

  const barsByString = order.map((s) => splitBars(stringMap.get(s)![0]));
  const barCount = barsByString[0].length;
  if (barCount === 0 || barsByString.some((b) => b.length !== barCount)) {
    return null;
  }

  const safeBpm = Math.max(40, Math.min(220, Math.round(bpm ?? 70)));
  const safeTitle = title.replace(/["\\]/g, "'").slice(0, 80);

  const texBars: string[] = [];
  let totalNotes = 0;

  for (let barIdx = 0; barIdx < barCount; barIdx++) {
    const segs = order.map((_, si) => barsByString[si][barIdx]);
    const maxLen = Math.max(...segs.map((s) => s.length));
    if (maxLen === 0) continue;
    const padded = segs.map((s) => s.padEnd(maxLen, '-'));

    const events: string[] = [];
    let col = 0;
    while (col < maxLen) {
      const notesAtCol: Array<{ fret: string; stringNum: number }> = [];
      let advance = 1;

      for (let si = 0; si < 4; si++) {
        const ch = padded[si][col];
        if (ch >= '0' && ch <= '9') {
          const next = padded[si][col + 1];
          const twoDigit =
            next >= '0' && next <= '9' ? Number(ch + next) : Number.NaN;
          if (!Number.isNaN(twoDigit) && twoDigit <= 24) {
            notesAtCol.push({ fret: String(twoDigit), stringNum: si + 1 });
            advance = Math.max(advance, 2);
          } else {
            notesAtCol.push({ fret: ch, stringNum: si + 1 });
          }
        } else if (ch === 'x' || ch === 'X') {
          notesAtCol.push({ fret: 'x', stringNum: si + 1 });
        }
      }

      if (notesAtCol.length === 1) {
        events.push(`${notesAtCol[0].fret}.${notesAtCol[0].stringNum}`);
        totalNotes++;
      } else if (notesAtCol.length > 1) {
        // Stacked columns in source ASCII tabs are often sequential shorthand or shifted lines;
        // refuse to guess order or turn them into unintended dyads/chords.
        return null;
      }

      col += advance;
    }

    if (events.length === 0) continue;

    // Pick a clean rhythmic subdivision matching actual note count without fabricating notes
    let duration = 4;
    if (events.length === 1) duration = 1;
    else if (events.length === 2) duration = 2;
    else if (events.length <= 4) duration = 4;
    else if (events.length <= 8) duration = 8;
    else duration = 16;

    const styledEvents = events.map((ev, i) => (i === 0 ? `${ev}.${duration}` : ev));
    texBars.push(styledEvents.join(' '));
  }

  if (totalNotes === 0 || texBars.length === 0) return null;

  // alphaTab string numbering: 1=G2, 2=D2, 3=A1, 4=E1
  return [
    `\\title "${safeTitle}"`,
    `\\tempo ${safeBpm}`,
    `\\instrument 33`,
    `\\tuning G2 D2 A1 E1`,
    `.`,
    texBars.join(' | '),
  ].join('\n');
}

export function formatDurationSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hours > 0) {
    return `${hours} h ${String(mins).padStart(2, '0')} min`;
  }
  if (mins > 0) {
    return `${mins} min ${String(secs).padStart(2, '0')} s`;
  }
  return `${secs} s`;
}
