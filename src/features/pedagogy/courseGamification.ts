import { CourseDataset } from './courseModel';
import { CourseProgressState } from './courseProgressStore';

export interface GamificationBadge {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  current: number;
  target: number;
  unit: string;
}

export interface BassistLevelInfo {
  level: number;
  title: string;
  xp: number;
  levelMinXp: number;
  nextLevelXp: number | null;
  progressPercent: number;
}

export interface WeekComparisonRow {
  semaine: number;
  mois: number;
  titre: string;
  songName: string | null;
  completedSessions: number;
  totalSessions: number;
  exercisesDone: number;
  exercisesTotal: number;
  speedsDone: number;
  speedsTotal: number;
  practiceSeconds: number;
  avgConfidence: number | null;
  percent: number;
  xpEarned: number;
  status: 'termine' | 'en_cours' | 'a_decouvrir';
  firstSessionId: string;
}

export interface GamificationSummary {
  levelInfo: BassistLevelInfo;
  totalXp: number;
  streakDays: number;
  totalSpeedsValidated: number;
  totalExercisesCompleted: number;
  totalCriteriaChecked: number;
  totalSessionsCompleted: number;
  totalWeeksCompleted: number;
  badges: GamificationBadge[];
  unlockedBadgesCount: number;
  weekComparisons: WeekComparisonRow[];
}

const LEVEL_THRESHOLDS: Array<{ level: number; xp: number; title: string }> = [
  { level: 1, xp: 0, title: 'Premières Cordes' },
  { level: 2, xp: 120, title: 'Pulse Solide' },
  { level: 3, xp: 320, title: 'Grooveur Assidu' },
  { level: 4, xp: 650, title: 'Architecte du Manche' },
  { level: 5, xp: 1100, title: 'Maître des Syncopes' },
  { level: 6, xp: 1700, title: 'Pilier Funk & Soul' },
  { level: 7, xp: 2500, title: 'Bassiste de Scène' },
  { level: 8, xp: 3600, title: 'Légende du Groove' },
];

export const XP_RULES = {
  speedTier: 10,
  criterion: 15,
  exercise: 25,
  session: 60,
  fullWeekBonus: 100,
} as const;

function dayKey(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function computeStreakDays(progress: CourseProgressState): number {
  const days = new Set<string>();
  for (const entry of Object.values(progress.sessions)) {
    if (entry.declared.completedAt) {
      const k = dayKey(entry.declared.completedAt);
      if (k) days.add(k);
    }
    if (entry.measured.lastPracticedAt) {
      const k = dayKey(entry.measured.lastPracticedAt);
      if (k) days.add(k);
    }
  }
  if (days.size === 0) return 0;

  const cursor = new Date();
  const todayKey = dayKey(cursor.toISOString());
  const yest = new Date(cursor.getTime() - 86_400_000);
  const yestKey = dayKey(yest.toISOString());

  let startOffset = 0;
  if (todayKey && days.has(todayKey)) {
    startOffset = 0;
  } else if (yestKey && days.has(yestKey)) {
    startOffset = 1;
  } else {
    return 0;
  }

  let streak = 0;
  for (let i = startOffset; i < 365; i++) {
    const dt = new Date(cursor.getTime() - i * 86_400_000);
    const k = dayKey(dt.toISOString());
    if (k && days.has(k)) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

function resolveLevel(xp: number): BassistLevelInfo {
  let current = LEVEL_THRESHOLDS[0];
  let next: { level: number; xp: number; title: string } | null = null;
  for (let i = 0; i < LEVEL_THRESHOLDS.length; i++) {
    if (xp >= LEVEL_THRESHOLDS[i].xp) {
      current = LEVEL_THRESHOLDS[i];
      next = LEVEL_THRESHOLDS[i + 1] ?? null;
    }
  }
  const progressPercent = next
    ? Math.max(
        0,
        Math.min(100, Math.round(((xp - current.xp) / (next.xp - current.xp)) * 100))
      )
    : 100;
  return {
    level: current.level,
    title: current.title,
    xp,
    levelMinXp: current.xp,
    nextLevelXp: next ? next.xp : null,
    progressPercent,
  };
}

export function computeGamificationSummary(
  dataset: CourseDataset,
  progress: CourseProgressState
): GamificationSummary {
  let totalSpeedsValidated = 0;
  let totalExercisesCompleted = 0;
  let totalCriteriaChecked = 0;
  let totalSessionsCompleted = 0;
  let totalWeeksCompleted = 0;
  let totalPracticeSeconds = 0;
  let totalXp = 0;
  let lovelyDayCompleted = false;

  const weekComparisons: WeekComparisonRow[] = dataset.weeks.map((week) => {
    const allSessions = week.seanceFacultative
      ? [...week.seances, week.seanceFacultative]
      : week.seances;

    let completedSessions = 0;
    let exercisesDone = 0;
    let exercisesTotal = 0;
    let speedsDone = 0;
    let speedsTotal = 0;
    let practiceSeconds = 0;
    let xpEarned = 0;
    const confs: number[] = [];

    for (const s of week.seances) {
      const p = progress.sessions[s.id];
      if (p?.declared.completed) {
        completedSessions++;
        totalSessionsCompleted++;
        xpEarned += XP_RULES.session;
      }
    }

    for (const s of allSessions) {
      const p = progress.sessions[s.id];
      exercisesTotal += s.exercices.length;
      for (const ex of s.exercices) {
        const expectedSpeeds = ex.paliers?.length ? ex.paliers.length : 4;
        speedsTotal += expectedSpeeds;
        if (p?.declared.exercisesCompleted[ex.nom]) {
          exercisesDone++;
          totalExercisesCompleted++;
          xpEarned += XP_RULES.exercise;
        }
        const validatedArr = p?.declared.exerciseSpeedsDone[ex.nom] ?? [];
        if (validatedArr.length > 0) {
          speedsDone += validatedArr.length;
          totalSpeedsValidated += validatedArr.length;
          xpEarned += validatedArr.length * XP_RULES.speedTier;
        }
      }

      if (p) {
        const critCount = s.criteresReussite.filter((c) =>
          Boolean(p.declared.criteriaChecked[c])
        ).length;
        totalCriteriaChecked += critCount;
        xpEarned += critCount * XP_RULES.criterion;
        practiceSeconds += p.measured.practiceSeconds;
        totalPracticeSeconds += p.measured.practiceSeconds;
        if (p.declared.confidence) confs.push(p.declared.confidence);
      }
    }

    const weekComplete =
      week.seances.length > 0 && completedSessions >= week.seances.length;
    if (weekComplete) {
      totalWeeksCompleted++;
      xpEarned += XP_RULES.fullWeekBonus;
      if (week.semaine === 21) lovelyDayCompleted = true;
    }

    totalXp += xpEarned;

    const totalUnits = week.seances.length * 2 + exercisesTotal;
    const doneUnits = completedSessions * 2 + exercisesDone;
    const percent =
      totalUnits > 0
        ? Math.min(100, Math.round((doneUnits / totalUnits) * 100))
        : 0;

    const avgConfidence =
      confs.length > 0
        ? Math.round((confs.reduce((a, b) => a + b, 0) / confs.length) * 10) / 10
        : null;

    const status: WeekComparisonRow['status'] = weekComplete
      ? 'termine'
      : doneUnits > 0 || speedsDone > 0 || practiceSeconds > 0
      ? 'en_cours'
      : 'a_decouvrir';

    return {
      semaine: week.semaine,
      mois: week.mois,
      titre: week.titre,
      songName: week.morceau?.nom ?? null,
      completedSessions,
      totalSessions: week.seances.length,
      exercisesDone,
      exercisesTotal,
      speedsDone,
      speedsTotal,
      practiceSeconds,
      avgConfidence,
      percent,
      xpEarned,
      status,
      firstSessionId: week.seances[0]?.id ?? '',
    };
  });

  const streakDays = computeStreakDays(progress);
  const practiceMinutes = Math.floor(totalPracticeSeconds / 60);

  const badges: GamificationBadge[] = [
    {
      id: 'first-tier',
      title: 'Premier palier',
      description: 'Valider 1 palier BPM proprement',
      unlocked: totalSpeedsValidated >= 1,
      current: Math.min(totalSpeedsValidated, 1),
      target: 1,
      unit: 'palier',
    },
    {
      id: 'first-session',
      title: 'En place !',
      description: 'Valider sa première séance complète',
      unlocked: totalSessionsCompleted >= 1,
      current: Math.min(totalSessionsCompleted, 1),
      target: 1,
      unit: 'séance',
    },
    {
      id: 'speed-ladder-10',
      title: 'Tortue → Lièvre',
      description: 'Valider 10 paliers de vitesse progressifs',
      unlocked: totalSpeedsValidated >= 10,
      current: Math.min(totalSpeedsValidated, 10),
      target: 10,
      unit: 'paliers',
    },
    {
      id: 'full-week',
      title: 'Semaine bouclée',
      description: 'Terminer toutes les séances obligatoires d’un module',
      unlocked: totalWeeksCompleted >= 1,
      current: Math.min(totalWeeksCompleted, 1),
      target: 1,
      unit: 'module',
    },
    {
      id: 'practice-60m',
      title: '1 heure de groove',
      description: 'Cumuler 60 min au chrono mesuré',
      unlocked: practiceMinutes >= 60,
      current: Math.min(practiceMinutes, 60),
      target: 60,
      unit: 'min',
    },
    {
      id: 'lovely-day',
      title: 'Cap Lovely Day',
      description: 'Valider tout le module S21 (Bill Withers)',
      unlocked: lovelyDayCompleted,
      current: lovelyDayCompleted ? 1 : 0,
      target: 1,
      unit: 'module',
    },
    {
      id: 'exercises-20',
      title: 'Régularité d’acier',
      description: 'Cocher 20 exercices terminés',
      unlocked: totalExercisesCompleted >= 20,
      current: Math.min(totalExercisesCompleted, 20),
      target: 20,
      unit: 'ex.',
    },
    {
      id: 'streak-3',
      title: '3 jours d’affilée',
      description: 'Pratiquer 3 jours consécutifs',
      unlocked: streakDays >= 3,
      current: Math.min(streakDays, 3),
      target: 3,
      unit: 'jours',
    },
  ];

  return {
    levelInfo: resolveLevel(totalXp),
    totalXp,
    streakDays,
    totalSpeedsValidated,
    totalExercisesCompleted,
    totalCriteriaChecked,
    totalSessionsCompleted,
    totalWeeksCompleted,
    badges,
    unlockedBadgesCount: badges.filter((b) => b.unlocked).length,
    weekComparisons,
  };
}
