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

export type DifficultyTier = 1 | 2 | 3 | 4 | 5;

export type ExerciseStageRole =
  | 'base'
  | 'build'
  | 'section'
  | 'full_groove'
  | 'play_along';

export const DIFFICULTY_LEVEL_META: Record<
  DifficultyTier,
  { label: string; shortLabel: string; toneClass: string; desc: string }
> = {
  1: {
    label: 'Débutant',
    shortLabel: 'Niv. 1',
    toneClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    desc: 'Pulsation, fondamentales et premiers repères sur le manche',
  },
  2: {
    label: 'Accessible',
    shortLabel: 'Niv. 2',
    toneClass: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
    desc: 'Premiers riffs complets, silences propres et changements de cordes',
  },
  3: {
    label: 'Intermédiaire',
    shortLabel: 'Niv. 3',
    toneClass: 'border-[#8a4fd1]/50 bg-[#663399]/20 text-[#d7b8f7]',
    desc: 'Octaves, contretemps, lignes mélodiques et sections variées',
  },
  4: {
    label: 'Avancé',
    shortLabel: 'Niv. 4',
    toneClass: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
    desc: 'Doubles croches funk/soul, syncopes précises et passages techniques',
  },
  5: {
    label: 'Expert',
    shortLabel: 'Niv. 5',
    toneClass: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
    desc: 'Endurance continue, mesures impaires, unissons et maîtrise de scène',
  },
};

export const EXERCISE_STAGE_META: Record<
  ExerciseStageRole,
  { step: number; label: string; shortLabel: string; badgeClass: string; hint: string }
> = {
  base: {
    step: 1,
    label: 'Étape 1 · La base',
    shortLabel: '1. Base',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    hint: 'Fondamentales et pulsation simple sur le vrai morceau',
  },
  build: {
    step: 2,
    label: 'Étape 2 · Ajout difficulté',
    shortLabel: '2. Difficulté',
    badgeClass: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
    hint: 'Le vrai motif rythmique avec ses silences et liaisons',
  },
  section: {
    step: 3,
    label: 'Étape 3 · Mesures spécifiques',
    shortLabel: '3. Mesures clés',
    badgeClass: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
    hint: 'Passage précis du morceau (refrain, break ou variation)',
  },
  full_groove: {
    step: 4,
    label: 'Étape 4 · Enchaînement',
    shortLabel: '4. Section',
    badgeClass: 'border-[#8a4fd1]/50 bg-[#663399]/25 text-[#d7b8f7]',
    hint: '4 mesures réelles enchaînées au tempo cible',
  },
  play_along: {
    step: 5,
    label: 'Étape 5 · Morceau entier & Vidéo',
    shortLabel: '5. Chanson + Vidéo',
    badgeClass: 'border-[#e3c28d]/60 bg-[#e3c28d]/15 text-[#f3dec0]',
    hint: 'Joue le morceau complet avec la vidéo synchronisée',
  },
};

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
  alphaTex?: string | null;
  tip?: string | null;
  stageRole?: ExerciseStageRole;
  difficultyLevel?: DifficultyTier;
  barRange?: string;
  sourceSongId?: number;
  isFullSongAction?: boolean;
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
  galluTip?: string | null;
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

export type CourseHarPackKey = 'pack1' | 'pack2';

export const COURSE_HAR_PACK_PATHS: Record<CourseHarPackKey, string> = {
  pack1: 'assets/aistudio/musique_cours_23333b3d.txt',
  pack2: 'assets/aistudio/cours_full_73aff215.json',
};

export const COURSE_HAR_PACK_PATH = COURSE_HAR_PACK_PATHS.pack1;

// Duplicate Songsterr entry in cours_full_73aff215.json (keep #445706 Sir Duke full 10 tracks)
export const COURSE_HAR_EXCLUDED_SONG_IDS = new Set<number>([395063]);

export const COURSE_HAR_SONGS: Record<
  number,
  {
    title: string;
    artist: string;
    style: string;
    weekLabel: string;
    bpm?: number;
    tuning?: string;
    pack: CourseHarPackKey;
  }
> = {
  // Pack 1 (10 existing songs)
  10586: { title: 'Billie Jean', artist: 'Michael Jackson', style: 'Funk / Soul', weekLabel: 'S05–S06', bpm: 117, pack: 'pack1' },
  29553: { title: 'Superstition', artist: 'Stevie Wonder', style: 'Funk / Soul', weekLabel: 'S16', bpm: 100, pack: 'pack1' },
  23836: { title: 'Higher Ground', artist: 'Red Hot Chili Peppers', style: 'Funk / Soul', weekLabel: 'S17', bpm: 141, pack: 'pack1' },
  12: { title: "Can't Stop", artist: 'Red Hot Chili Peppers', style: 'Rock Alternatif', weekLabel: 'S18', bpm: 92, pack: 'pack1' },
  498002: { title: 'Lovely Day', artist: 'Bill Withers', style: 'Funk / Soul', weekLabel: 'S21', bpm: 98, pack: 'pack1' },
  83791: { title: 'Around The World', artist: 'Daft Punk', style: 'Pop / Indie', weekLabel: 'S22', bpm: 121, pack: 'pack1' },
  4942: { title: 'Good Times', artist: 'Chic', style: 'Funk / Soul', weekLabel: 'S23', bpm: 112, pack: 'pack1' },
  577814: { title: 'Chan Chan', artist: 'Buena Vista Social Club', style: 'Jazz / Blues', weekLabel: 'S23', bpm: 80, pack: 'pack1' },
  11430: { title: 'Hysteria', artist: 'Muse', style: 'Rock Alternatif', weekLabel: 'S24', bpm: 93, pack: 'pack1' },
  391454: { title: 'Virtual Insanity', artist: 'Jamiroquai', style: 'Funk / Soul', weekLabel: 'S25', bpm: 85, pack: 'pack1' },

  // Pack 2 (21 new unique songs from cours_full_73aff215.json)
  8711: { title: 'With Or Without You', artist: 'U2', style: 'Rock Alternatif', weekLabel: 'S01', bpm: 110, pack: 'pack2' },
  14: { title: 'Come As You Are', artist: 'Nirvana', style: 'Rock Alternatif', weekLabel: 'S02', bpm: 120, tuning: 'D standard (D G C F)', pack: 'pack2' },
  2760202: { title: 'Seven Nation Army', artist: 'The White Stripes', style: 'Rock Alternatif', weekLabel: 'S03–S04', bpm: 124, pack: 'pack2' },
  19635: { title: 'Three Little Birds', artist: 'Bob Marley', style: 'Reggae / Dub', weekLabel: 'S04', bpm: 146, pack: 'pack2' },
  432003: { title: 'Stand By Me', artist: 'Ben E. King', style: 'Funk / Soul', weekLabel: 'S05', bpm: 120, pack: 'pack2' },
  549: { title: 'Feel Good Inc.', artist: 'Gorillaz', style: 'Pop / Indie', weekLabel: 'S07', bpm: 139, tuning: 'Eb standard (Eb Ab Db Gb)', pack: 'pack2' },
  371: { title: 'Another One Bites the Dust', artist: 'Queen', style: 'Rock Alternatif', weekLabel: 'S08', bpm: 112, pack: 'pack2' },
  17042: { title: 'Under Pressure', artist: 'Queen & David Bowie', style: 'Rock Alternatif', weekLabel: 'S09', bpm: 114, pack: 'pack2' },
  23785: { title: 'Otherside', artist: 'Red Hot Chili Peppers', style: 'Rock Alternatif', weekLabel: 'S10', bpm: 117, pack: 'pack2' },
  388853: { title: 'Get Lucky', artist: 'Daft Punk', style: 'Funk / Soul', weekLabel: 'S11', bpm: 120, pack: 'pack2' },
  12614: { title: 'Is This Love', artist: 'Bob Marley and The Wailers', style: 'Reggae / Dub', weekLabel: 'S12', bpm: 120, pack: 'pack2' },
  439: { title: 'Californication', artist: 'Red Hot Chili Peppers', style: 'Rock Alternatif', weekLabel: 'S14', bpm: 96, pack: 'pack2' },
  438: { title: 'Every Breath You Take', artist: 'The Police', style: 'Pop / Indie', weekLabel: 'S15', bpm: 117, tuning: 'Eb standard (Eb Ab Db Gb)', pack: 'pack2' },
  256: { title: 'Sunshine Of Your Love', artist: 'Cream', style: 'Rock Alternatif', weekLabel: 'S15', bpm: 116, pack: 'pack2' },
  21676: { title: 'I Wish', artist: 'Stevie Wonder', style: 'Funk / Soul', weekLabel: 'S16', bpm: 105, pack: 'pack2' },
  8716: { title: 'Starlight', artist: 'Muse', style: 'Rock Alternatif', weekLabel: 'S19', bpm: 122, pack: 'pack2' },
  17070: { title: "Sittin' On The Dock Of The Bay", artist: 'Otis Redding', style: 'Funk / Soul', weekLabel: 'S19', bpm: 104, pack: 'pack2' },
  382153: { title: 'Lose Yourself To Dance', artist: 'Daft Punk', style: 'Funk / Soul', weekLabel: 'S20', bpm: 100, tuning: 'Eb standard (Eb Ab Db Gb)', pack: 'pack2' },
  15761: { title: 'Money', artist: 'Pink Floyd', style: 'Rock Alternatif', weekLabel: 'S22', bpm: 119, pack: 'pack2' },
  49: { title: 'Scar Tissue', artist: 'Red Hot Chili Peppers', style: 'Rock Alternatif', weekLabel: 'S24', bpm: 89, pack: 'pack2' },
  445706: { title: 'Sir Duke', artist: 'Stevie Wonder', style: 'Funk / Soul', weekLabel: 'S25–S26', bpm: 108, tuning: 'Eb standard (Eb Ab Db Gb)', pack: 'pack2' },
};

export interface RoadmapSongItem {
  title: string;
  artist: string;
  weeks: string;
  bpm: number;
  focus: string;
  courseHarSongId?: number;
  songsterrSearch?: string;
}

export interface RoadmapPhase {
  month: number;
  title: string;
  skillFocus: string;
  pedagogyNote: string;
  songs: RoadmapSongItem[];
}

/**
 * 6-phase real-song progression aligned with BassBuzz / StudyBass / TalkingBass fundamentals.
 * Built solely from 31 real Songsterr transcriptions bundled in the course packs.
 */
export const REAL_SONG_ROADMAP: RoadmapPhase[] = [
  {
    month: 1,
    title: 'Mission 1 — Décollage : pulsation & premiers riffs mythiques',
    skillFocus: 'Alternance index-majeur, étouffement main gauche, noires/croches régulières, placement sur la grosse caisse.',
    pedagogyNote: 'Chaque leçon démarre sur les vraies fondamentales d’une chanson, ajoute le rythme exact puis les mesures clés avant de lancer la vidéo.',
    songs: [
      {
        title: 'With Or Without You',
        artist: 'U2',
        weeks: 'S01',
        bpm: 110,
        focus: 'Endurance sur croches régulières (fondamentales D–A–Bm–G)',
        courseHarSongId: 8711,
      },
      {
        title: 'Come As You Are',
        artist: 'Nirvana',
        weeks: 'S02',
        bpm: 120,
        focus: 'Riff hypnotique sur 2 cordes (accordage D standard — D G C F)',
        courseHarSongId: 14,
      },
      {
        title: 'Seven Nation Army',
        artist: 'The White Stripes',
        weeks: 'S03–S04',
        bpm: 124,
        focus: 'Riff principal, régularité de main gauche et silences propres',
        courseHarSongId: 2760202,
      },
      {
        title: 'Three Little Birds',
        artist: 'Bob Marley',
        weeks: 'S04',
        bpm: 146,
        focus: 'Sens du temps fort et espace entre les notes (feel reggae simple)',
        courseHarSongId: 19635,
      },
    ],
  },
  {
    month: 2,
    title: 'Phase 2 — Groove, staccato & indépendance des doigts',
    skillFocus: 'Croches propres, notes coupées (staccato), sauts de corde (fondamentale–quinte–octave) et première approche du slap.',
    pedagogyNote: 'Chaque silence est joué activement. C’est la durée des notes qui fait danser la ligne, pas la vitesse.',
    songs: [
      {
        title: 'Stand By Me',
        artist: 'Ben E. King',
        weeks: 'S05',
        bpm: 120,
        focus: 'Cellule répétitive culte + notes d’approche chromatiques simples',
        courseHarSongId: 432003,
      },
      {
        title: 'Billie Jean',
        artist: 'Michael Jackson',
        weeks: 'S05–S06',
        bpm: 117,
        focus: 'Endurance main droite et motif mineur hypnotique en place',
        courseHarSongId: 10586,
      },
      {
        title: 'Feel Good Inc.',
        artist: 'Gorillaz',
        weeks: 'S07',
        bpm: 139,
        focus: 'Riff fondamentale/quinte/octave iconique (accordage Eb standard)',
        courseHarSongId: 549,
      },
      {
        title: 'Another One Bites the Dust',
        artist: 'Queen',
        weeks: 'S08',
        bpm: 112,
        focus: 'Attaque sèche, silences francs et placement sur le contretemps',
        courseHarSongId: 371,
      },
    ],
  },
  {
    month: 3,
    title: 'Phase 3 — Contretemps, octaves & triades sur la grille',
    skillFocus: 'Tierces/quintes/octaves, contretemps, transposition sur le manche et jeu mélodique au-dessus des accords.',
    pedagogyNote: 'On quitte les chiffres de tablature pour relier chaque note à l’accord qu’elle souligne (fondamentale, 3ce, 5te, 8ve).',
    songs: [
      {
        title: 'Under Pressure',
        artist: 'Queen & David Bowie',
        weeks: 'S09',
        bpm: 114,
        focus: 'Précision rythmique en doubles croches courtes sur un motif simple',
        courseHarSongId: 17042,
      },
      {
        title: 'Otherside',
        artist: 'Red Hot Chili Peppers',
        weeks: 'S10',
        bpm: 117,
        focus: 'Ligne mélodique, changements de cordes fluides et dynamique',
        courseHarSongId: 23785,
      },
      {
        title: 'Get Lucky',
        artist: 'Daft Punk',
        weeks: 'S11',
        bpm: 120,
        focus: 'Octaves disco, transposition et régularité sur 4 accords',
        courseHarSongId: 388853,
      },
      {
        title: 'Is This Love',
        artist: 'Bob Marley and The Wailers',
        weeks: 'S12',
        bpm: 120,
        focus: 'Ligatures, décalages et assise profonde derrière la batterie',
        courseHarSongId: 12614,
      },
    ],
  },
  {
    month: 4,
    title: 'Phase 4 — Accords, notes de passage & doubles croches funk',
    skillFocus: 'Arpèges majeurs/mineurs, chromatismes d’approche, notes mortes (ghost notes) et premières lignes en doubles croches.',
    pedagogyNote: 'On prépare le moteur rythmique des morceaux funk/soul : compter en « 1 e & a » avant d’accélérer.',
    songs: [
      {
        title: 'Californication',
        artist: 'Red Hot Chili Peppers',
        weeks: 'S14',
        bpm: 96,
        focus: 'Ligne chantante sur accords mineurs et liaisons propres',
        courseHarSongId: 439,
      },
      {
        title: 'Every Breath You Take',
        artist: 'The Police',
        weeks: 'S15',
        bpm: 117,
        focus: 'Pompe pop régulière et étouffement (accordage Eb standard)',
        courseHarSongId: 438,
      },
      {
        title: 'Sunshine Of Your Love',
        artist: 'Cream',
        weeks: 'S15',
        bpm: 116,
        focus: 'Boîte pentatonique mineure et note bleue dans un riff rock-blues',
        courseHarSongId: 256,
      },
      {
        title: 'Superstition',
        artist: 'Stevie Wonder',
        weeks: 'S16',
        bpm: 100,
        focus: 'Subdivision doubles croches funk et attaque ferme',
        courseHarSongId: 29553,
      },
      {
        title: 'I Wish',
        artist: 'Stevie Wonder',
        weeks: 'S16',
        bpm: 105,
        focus: 'Endurance pentatonique funk en doubles croches continues',
        courseHarSongId: 21676,
      },
      {
        title: 'Higher Ground',
        artist: 'Red Hot Chili Peppers',
        weeks: 'S17',
        bpm: 141,
        focus: 'Slap/pop en octaves et notes mortes propres',
        courseHarSongId: 23836,
      },
    ],
  },
  {
    month: 5,
    title: 'Phase 5 — Syncopes soul/R&B & endurance rythmique',
    skillFocus: 'Moteur doubles croches, syncopes décalées, mesures impaires, notes de passage chromatiques et écoute de la poche.',
    pedagogyNote: 'Avant de jouer un morceau syncopé entier, on isole d’abord son squelette rythmique sur une note, puis on ajoute la quinte, puis les transitions.',
    songs: [
      {
        title: "Can't Stop",
        artist: 'Red Hot Chili Peppers',
        weeks: 'S18',
        bpm: 92,
        focus: 'Étouffement percussif main gauche et groove slap syncopé',
        courseHarSongId: 12,
      },
      {
        title: 'Starlight',
        artist: 'Muse',
        weeks: 'S19',
        bpm: 122,
        focus: 'Jeu pop-rock soutenu, attaque homogène et dynamique de refrain',
        courseHarSongId: 8716,
      },
      {
        title: "Sittin' On The Dock Of The Bay",
        artist: 'Otis Redding',
        weeks: 'S19',
        bpm: 104,
        focus: 'Soul détendue, notes liées et mouvement mélodique sur la grille',
        courseHarSongId: 17070,
      },
      {
        title: 'Lose Yourself To Dance',
        artist: 'Daft Punk',
        weeks: 'S20',
        bpm: 100,
        focus: 'Groove funk minimaliste, syncopes et espace (accordage Eb standard)',
        courseHarSongId: 382153,
      },
      {
        title: 'Lovely Day',
        artist: 'Bill Withers',
        weeks: 'S21',
        bpm: 98,
        focus: 'Syncopes doubles croches (E–C#m7–Amaj7–Cmaj7/B), quinte sous le doigt et note de passage Ré#→Do#',
        courseHarSongId: 498002,
      },
      {
        title: 'Around The World',
        artist: 'Daft Punk',
        weeks: 'S22',
        bpm: 121,
        focus: 'Endurance, fluidité des sauts de corde et régularité absolue',
        courseHarSongId: 83791,
      },
      {
        title: 'Money',
        artist: 'Pink Floyd',
        weeks: 'S22',
        bpm: 119,
        focus: 'Riff légendaire en mesure impaire 7/4 et contrôle du temps fort',
        courseHarSongId: 15761,
      },
    ],
  },
  {
    month: 6,
    title: 'Phase 6 — Styles complets, endurance & autonomie',
    skillFocus: 'Disco slap/ghost notes, tumbao latin, 16es continues à haute vitesse, groove jazz-funk et mise en place sur morceau entier.',
    pedagogyNote: 'À ce stade, chaque semaine combine un extrait réel vérifié et un travail d’oreille pour apprendre n’importe quel nouveau titre en autonomie.',
    songs: [
      {
        title: 'Good Times',
        artist: 'Chic',
        weeks: 'S23',
        bpm: 112,
        focus: 'Groove disco emblématique, ghost notes et relance sur le 4',
        courseHarSongId: 4942,
      },
      {
        title: 'Chan Chan',
        artist: 'Buena Vista Social Club',
        weeks: 'S23',
        bpm: 80,
        focus: 'Placement tumbao syncopé et respiration afro-cubaine',
        courseHarSongId: 577814,
      },
      {
        title: 'Hysteria',
        artist: 'Muse',
        weeks: 'S24',
        bpm: 93,
        focus: 'Test d’endurance doubles croches continues sur cordes à vide/frettées',
        courseHarSongId: 11430,
      },
      {
        title: 'Scar Tissue',
        artist: 'Red Hot Chili Peppers',
        weeks: 'S24',
        bpm: 89,
        focus: 'Respiration mélodique, slides propres et soutien du groove calme',
        courseHarSongId: 49,
      },
      {
        title: 'Virtual Insanity',
        artist: 'Jamiroquai',
        weeks: 'S25',
        bpm: 85,
        focus: 'Groove acid-jazz syncopé, placement détendu et contrôle des durées',
        courseHarSongId: 391454,
      },
      {
        title: 'Sir Duke',
        artist: 'Stevie Wonder',
        weeks: 'S25–S26',
        bpm: 108,
        focus: 'Unisson funk culte, démanchés rapides et précision (Eb standard)',
        courseHarSongId: 445706,
      },
    ],
  },
];

export interface LessonTransitionGuide {
  fromPrevTitle: string | null;
  fromPrevNote: string;
  techniqueFocus: string;
  consolidationBridge: string;
  nextTitle: string | null;
  nextNote: string;
}

/**
 * Explains how the current lesson connects to previous acquired skills,
 * isolates the technical difficulty, consolidates it inside easier/known material,
 * and bridges cleanly to the next step.
 */
export function buildLessonTransition(
  weeks: CourseWeek[],
  week: CourseWeek,
  session: CourseSession
): LessonTransitionGuide {
  const weekIdx = weeks.findIndex((w) => w.semaine === week.semaine);
  const prevWeek = weekIdx > 0 ? weeks[weekIdx - 1] : null;
  const nextWeek = weekIdx >= 0 && weekIdx < weeks.length - 1 ? weeks[weekIdx + 1] : null;
  const sessionIdx = week.seances.findIndex((s) => s.id === session.id);
  const prevSession = sessionIdx > 0 ? week.seances[sessionIdx - 1] : null;
  const nextSession =
    sessionIdx >= 0 && sessionIdx < week.seances.length - 1
      ? week.seances[sessionIdx + 1]
      : null;

  const songShort = week.morceau?.nom
    ? week.morceau.nom.split('—').pop()?.trim() || week.morceau.nom
    : null;

  const fromPrevTitle = prevSession
    ? `${prevSession.id} · ${prevSession.titre}`
    : prevWeek
    ? `S${String(prevWeek.semaine).padStart(2, '0')} · ${prevWeek.titre}`
    : null;

  const fromPrevNote = prevSession
    ? `Tu t’appuies sur ce que tu viens d’ancrer dans « ${prevSession.titre} » pour franchir un cran de fluidité sans repartir de zéro.`
    : prevWeek
    ? `Après « ${prevWeek.titre} » (${prevWeek.theme.toLowerCase()}), on ajoute une couche musicale précise tout en gardant ton assise rythmique déjà acquise.`
    : 'Point de départ idéal : concentre-toi uniquement sur un son rond, une posture détendue et la pulsation régulière.';

  const techniqueFocus =
    session.competence || week.theme || 'Précision rythmique et contrôle de la main droite';

  const consolidationBridge = songShort
    ? `Une fois le geste technique isolé lentement, reviens sur une section plus simple ou déjà connue de « ${songShort} » : alterne 1 minute d’exercice ciblé et 1 minute dans le morceau entier pour que le geste devienne naturel.`
    : 'Alterne toujours 1 minute sur le passage technique lent et 1 minute sur un riff plus simple déjà acquis : c’est cet aller-retour qui ancre vraiment la mémoire musculaire.';

  const nextTitle = nextSession
    ? `${nextSession.id} · ${nextSession.titre}`
    : nextWeek
    ? `S${String(nextWeek.semaine).padStart(2, '0')} · ${nextWeek.titre}`
    : null;

  const nextNote = nextSession
    ? `Dès que ce passage passe 3 fois proprement, enchaîne vers « ${nextSession.titre} » pour assembler le morceau entier.`
    : nextWeek
    ? `Ce module ouvre la porte à « ${nextWeek.titre} » où tu réutiliseras cette même sensation rythmique dans un nouveau contexte musical.`
    : 'Tu arrives au bout du parcours : sélectionne 3 morceaux complets pour ton bilan de scène !';

  return {
    fromPrevTitle,
    fromPrevNote,
    techniqueFocus,
    consolidationBridge,
    nextTitle,
    nextNote,
  };
}

export function getShareableSongListText(): string {
  const lines: string[] = [
    'Liste des morceaux réels à récupérer sur Songsterr pour Bass Cours :',
    '',
  ];
  for (const phase of REAL_SONG_ROADMAP) {
    lines.push(`=== Mois ${phase.month} — ${phase.title} ===`);
    for (const song of phase.songs) {
      const status = song.courseHarSongId ? '[Déjà intégré]' : '[À importer]';
      lines.push(
        `- ${status} ${song.artist} — ${song.title} (${song.bpm} BPM, ${song.weeks}) : ${song.focus}`
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function buildGalluModuleAdvice(
  week: CourseWeek,
  session: CourseSession,
  stageTab: 'cours' | 'exercices' | 'bilan'
): { title: string; message: string; pose: 'play' | 'coach' } {
  if (session.galluTip?.trim()) {
    return {
      title: `Gallu · ${session.id}`,
      message: session.galluTip.trim(),
      pose: stageTab === 'exercices' ? 'play' : 'coach',
    };
  }
  const songName = week.morceau?.nom;
  const hasHar = Boolean(week.morceau?.courseHarSongIds?.length);
  if (stageTab === 'cours') {
    if (hasHar && songName) {
      return {
        title: `Gallu · Cap sur ${songName.split('—').pop()?.trim() || songName}`,
        message:
          'Isole d’abord la difficulté technique sur le papier, écoute la cible dans le morceau réel, puis appuie-toi sur les parties plus simples déjà acquises pour jouer la chanson entière en confiance.',
        pose: 'coach',
      };
    }
    return {
      title: `Gallu · Objectif S${String(week.semaine).padStart(2, '0')}`,
      message:
        'Prends 2 minutes pour visualiser la transition depuis le module précédent. Si un réflexe est déjà acquis, passe directement aux exercices ou adapte la séance avec Personnaliser.',
      pose: 'coach',
    };
  }
  if (stageTab === 'bilan') {
    return {
      title: 'Gallu · Validation & XP',
      message:
        'Coche uniquement ce qui passe proprement 3 fois de suite sans crispation : chaque critère et chaque palier te rapporte de l’XP réelle et met à jour la comparaison entre tes leçons.',
      pose: 'coach',
    };
  }
  if (hasHar) {
    return {
      title: 'Gallu · Décompte prêt, à ta basse !',
      message:
        'Le décompte 1 · 2 · 3 · 4 démarre automatiquement dès que tu lances un exercice. Enchaîne les paliers lents, puis assemble dans le morceau complet via le bouton doré !',
      pose: 'play',
    };
  }
  return {
    title: 'Gallu · Méthode Tortue → Lièvre',
    message:
      'Clique sur un palier BPM pour caler le tempo. Valide-le dès que 3 boucles passent détendues, puis passe à une partie déjà acquise pour reposer la main et consolider le groove.',
    pose: 'play',
  };
}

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
  difficultyLevel?: DifficultyTier;
  targetSongId?: number;
  targetSongTitle?: string;
  targetSongArtist?: string;
  targetSongBpm?: number;
  targetSongTuning?: string;
  songMasterySteps?: string[];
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
  sourceSongId?: number;
  barRange?: string;
  stageRole?: ExerciseStageRole;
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
