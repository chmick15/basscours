import { CourseDataset } from './courseModel';

export const COURSE_PROGRESS_STORAGE_KEY = 'basscours_pedagogy_progress_v1';

export type ExerciseLevel = 'facile' | 'normale' | 'difficile';

export interface SessionDeclaredProgress {
  completed: boolean;
  completedAt: string | null;
  confidence: 1 | 2 | 3 | 4 | 5 | null;
  cleanBpm: number | null;
  notes: string;
  exercisesCompleted: Record<string, boolean>;
  exerciseSpeedsDone: Record<string, number[]>;
  exerciseLevels: Record<string, ExerciseLevel>;
  criteriaChecked: Record<string, boolean>;
}

export interface SessionMeasuredProgress {
  practiceSeconds: number;
  timerSessionsCount: number;
  lastPracticedAt: string | null;
}

export interface SessionProgressEntry {
  declared: SessionDeclaredProgress;
  measured: SessionMeasuredProgress;
}

export interface CourseProgressState {
  format: 'basscours.parcours-progress';
  version: 1;
  updatedAt: string;
  sessions: Record<string, SessionProgressEntry>;
}

export interface CourseEstimatedSummary {
  declaredCompletedObligatory: number;
  totalObligatory: number;
  declaredCompletedOptional: number;
  totalOptional: number;
  measuredTotalSeconds: number;
  measuredSessionsWithTime: number;
  estimatedPercent: number;
  averageConfidence: number | null;
}

export function createEmptySessionProgress(): SessionProgressEntry {
  return {
    declared: {
      completed: false,
      completedAt: null,
      confidence: null,
      cleanBpm: null,
      notes: '',
      exercisesCompleted: {},
      exerciseSpeedsDone: {},
      exerciseLevels: {},
      criteriaChecked: {},
    },
    measured: {
      practiceSeconds: 0,
      timerSessionsCount: 0,
      lastPracticedAt: null,
    },
  };
}

export function createEmptyCourseProgress(): CourseProgressState {
  return {
    format: 'basscours.parcours-progress',
    version: 1,
    updatedAt: new Date().toISOString(),
    sessions: {},
  };
}

function normalizeEntry(raw: unknown): SessionProgressEntry {
  const base = createEmptySessionProgress();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const dec = (obj.declared ?? {}) as Record<string, unknown>;
  const meas = (obj.measured ?? {}) as Record<string, unknown>;

  const confNum = typeof dec.confidence === 'number' ? Math.round(dec.confidence) : null;
  const validConf =
    confNum !== null && confNum >= 1 && confNum <= 5
      ? (confNum as 1 | 2 | 3 | 4 | 5)
      : null;

  const bpmNum = typeof dec.cleanBpm === 'number' && Number.isFinite(dec.cleanBpm)
    ? Math.max(30, Math.min(260, Math.round(dec.cleanBpm)))
    : null;

  const seconds =
    typeof meas.practiceSeconds === 'number' && Number.isFinite(meas.practiceSeconds)
      ? Math.max(0, Math.floor(meas.practiceSeconds))
      : 0;

  const timerCount =
    typeof meas.timerSessionsCount === 'number' && Number.isFinite(meas.timerSessionsCount)
      ? Math.max(0, Math.floor(meas.timerSessionsCount))
      : 0;

  const rawEx = dec.exercisesCompleted;
  const exercisesCompleted: Record<string, boolean> = {};
  if (rawEx && typeof rawEx === 'object') {
    for (const [k, v] of Object.entries(rawEx as Record<string, unknown>)) {
      if (typeof k === 'string' && v === true) {
        exercisesCompleted[k] = true;
      }
    }
  }

  const rawSpeeds = dec.exerciseSpeedsDone;
  const exerciseSpeedsDone: Record<string, number[]> = {};
  if (rawSpeeds && typeof rawSpeeds === 'object') {
    for (const [k, v] of Object.entries(rawSpeeds as Record<string, unknown>)) {
      if (typeof k === 'string' && Array.isArray(v)) {
        const clean = [...new Set(v.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)))].sort(
          (a, b) => a - b
        );
        if (clean.length > 0) exerciseSpeedsDone[k] = clean;
      }
    }
  }

  const rawLevels = dec.exerciseLevels;
  const exerciseLevels: Record<string, ExerciseLevel> = {};
  if (rawLevels && typeof rawLevels === 'object') {
    for (const [k, v] of Object.entries(rawLevels as Record<string, unknown>)) {
      if (typeof k === 'string' && (v === 'facile' || v === 'normale' || v === 'difficile')) {
        exerciseLevels[k] = v;
      }
    }
  }

  const rawCrit = dec.criteriaChecked;
  const criteriaChecked: Record<string, boolean> = {};
  if (rawCrit && typeof rawCrit === 'object') {
    for (const [k, v] of Object.entries(rawCrit as Record<string, unknown>)) {
      if (typeof k === 'string' && v === true) {
        criteriaChecked[k] = true;
      }
    }
  }

  return {
    declared: {
      completed: Boolean(dec.completed),
      completedAt: typeof dec.completedAt === 'string' ? dec.completedAt : null,
      confidence: validConf,
      cleanBpm: bpmNum,
      notes: typeof dec.notes === 'string' ? dec.notes : '',
      exercisesCompleted,
      exerciseSpeedsDone,
      exerciseLevels,
      criteriaChecked,
    },
    measured: {
      practiceSeconds: seconds,
      timerSessionsCount: timerCount,
      lastPracticedAt:
        typeof meas.lastPracticedAt === 'string' ? meas.lastPracticedAt : null,
    },
  };
}

export function loadCourseProgress(): CourseProgressState {
  try {
    const raw = window.localStorage.getItem(COURSE_PROGRESS_STORAGE_KEY);
    if (!raw) return createEmptyCourseProgress();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return createEmptyCourseProgress();
    const sessionsRaw = (parsed.sessions ?? {}) as Record<string, unknown>;
    const sessions: Record<string, SessionProgressEntry> = {};
    for (const [id, entry] of Object.entries(sessionsRaw)) {
      if (typeof id === 'string' && id.trim().length > 0) {
        sessions[id] = normalizeEntry(entry);
      }
    }
    return {
      format: 'basscours.parcours-progress',
      version: 1,
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString(),
      sessions,
    };
  } catch {
    return createEmptyCourseProgress();
  }
}

export function saveCourseProgress(state: CourseProgressState): void {
  try {
    window.localStorage.setItem(
      COURSE_PROGRESS_STORAGE_KEY,
      JSON.stringify({
        ...state,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Storage quota full or unavailable; fail silently without crashing UI
  }
}

export function getSessionProgress(
  state: CourseProgressState,
  sessionId: string
): SessionProgressEntry {
  return state.sessions[sessionId] ?? createEmptySessionProgress();
}

export function updateSessionDeclared(
  state: CourseProgressState,
  sessionId: string,
  patch: Partial<SessionDeclaredProgress>
): CourseProgressState {
  const prev = getSessionProgress(state, sessionId);
  const nextCompleted =
    patch.completed !== undefined ? patch.completed : prev.declared.completed;
  const nextCompletedAt =
    patch.completed === true
      ? prev.declared.completedAt ?? new Date().toISOString()
      : patch.completed === false
      ? null
      : prev.declared.completedAt;

  return {
    ...state,
    updatedAt: new Date().toISOString(),
    sessions: {
      ...state.sessions,
      [sessionId]: {
        ...prev,
        declared: {
          ...prev.declared,
          ...patch,
          completed: nextCompleted,
          completedAt: nextCompletedAt,
        },
      },
    },
  };
}

export function toggleExerciseCompleted(
  state: CourseProgressState,
  sessionId: string,
  exerciseName: string
): CourseProgressState {
  const prev = getSessionProgress(state, sessionId);
  const current = Boolean(prev.declared.exercisesCompleted[exerciseName]);
  const nextMap = { ...prev.declared.exercisesCompleted };
  if (current) {
    delete nextMap[exerciseName];
  } else {
    nextMap[exerciseName] = true;
  }
  return updateSessionDeclared(state, sessionId, {
    exercisesCompleted: nextMap,
  });
}

export function toggleExerciseSpeedDone(
  state: CourseProgressState,
  sessionId: string,
  exerciseName: string,
  bpm: number
): CourseProgressState {
  const prev = getSessionProgress(state, sessionId);
  const existing = prev.declared.exerciseSpeedsDone[exerciseName] ?? [];
  const nextArr = existing.includes(bpm)
    ? existing.filter((v) => v !== bpm)
    : [...existing, bpm].sort((a, b) => a - b);
  const nextMap = { ...prev.declared.exerciseSpeedsDone };
  if (nextArr.length === 0) {
    delete nextMap[exerciseName];
  } else {
    nextMap[exerciseName] = nextArr;
  }
  return updateSessionDeclared(state, sessionId, {
    exerciseSpeedsDone: nextMap,
  });
}

export function setExerciseLevel(
  state: CourseProgressState,
  sessionId: string,
  exerciseName: string,
  level: ExerciseLevel
): CourseProgressState {
  const prev = getSessionProgress(state, sessionId);
  return updateSessionDeclared(state, sessionId, {
    exerciseLevels: {
      ...prev.declared.exerciseLevels,
      [exerciseName]: level,
    },
  });
}

export function toggleCriterionChecked(
  state: CourseProgressState,
  sessionId: string,
  criterionText: string
): CourseProgressState {
  const prev = getSessionProgress(state, sessionId);
  const nextMap = { ...prev.declared.criteriaChecked };
  if (nextMap[criterionText]) {
    delete nextMap[criterionText];
  } else {
    nextMap[criterionText] = true;
  }
  return updateSessionDeclared(state, sessionId, {
    criteriaChecked: nextMap,
  });
}

export function addMeasuredPracticeTime(
  state: CourseProgressState,
  sessionId: string,
  elapsedSeconds: number
): CourseProgressState {
  const added = Math.max(0, Math.floor(elapsedSeconds));
  if (added <= 0) return state;
  const prev = getSessionProgress(state, sessionId);
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    sessions: {
      ...state.sessions,
      [sessionId]: {
        ...prev,
        measured: {
          practiceSeconds: prev.measured.practiceSeconds + added,
          timerSessionsCount: prev.measured.timerSessionsCount + 1,
          lastPracticedAt: new Date().toISOString(),
        },
      },
    },
  };
}

export function computeEstimatedSummary(
  dataset: CourseDataset,
  state: CourseProgressState
): CourseEstimatedSummary {
  let totalObligatory = 0;
  let declaredCompletedObligatory = 0;
  let totalOptional = 0;
  let declaredCompletedOptional = 0;
  let measuredTotalSeconds = 0;
  let measuredSessionsWithTime = 0;
  const confidenceValues: number[] = [];

  for (const week of dataset.weeks) {
    for (const s of week.seances) {
      totalObligatory++;
      const p = state.sessions[s.id];
      if (p?.declared.completed) declaredCompletedObligatory++;
      if (p?.declared.confidence) confidenceValues.push(p.declared.confidence);
      if (p && p.measured.practiceSeconds > 0) {
        measuredTotalSeconds += p.measured.practiceSeconds;
        measuredSessionsWithTime++;
      }
    }
    if (week.seanceFacultative) {
      totalOptional++;
      const p = state.sessions[week.seanceFacultative.id];
      if (p?.declared.completed) declaredCompletedOptional++;
      if (p?.declared.confidence) confidenceValues.push(p.declared.confidence);
      if (p && p.measured.practiceSeconds > 0) {
        measuredTotalSeconds += p.measured.practiceSeconds;
        measuredSessionsWithTime++;
      }
    }
  }

  const estimatedPercent =
    totalObligatory > 0
      ? Math.round((declaredCompletedObligatory / totalObligatory) * 100)
      : 0;

  const averageConfidence =
    confidenceValues.length > 0
      ? Math.round(
          (confidenceValues.reduce((acc, v) => acc + v, 0) / confidenceValues.length) * 10
        ) / 10
      : null;

  return {
    declaredCompletedObligatory,
    totalObligatory,
    declaredCompletedOptional,
    totalOptional,
    measuredTotalSeconds,
    measuredSessionsWithTime,
    estimatedPercent,
    averageConfidence,
  };
}

export function exportCourseProgressJson(state: CourseProgressState): string {
  return JSON.stringify(
    {
      ...state,
      format: 'basscours.parcours-progress',
      version: 1,
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );
}

export function parseCourseProgressJson(
  rawText: string
): { state: CourseProgressState | null; error: string | null } {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return { state: null, error: 'Fichier JSON invalide.' };
    }
    if (parsed.format !== 'basscours.parcours-progress') {
      return {
        state: null,
        error: 'Format non reconnu (attendu : sauvegarde Parcours Basse).',
      };
    }
    const sessionsRaw = parsed.sessions;
    if (!sessionsRaw || typeof sessionsRaw !== 'object') {
      return { state: null, error: 'Données de séances manquantes dans la sauvegarde.' };
    }
    const sessions: Record<string, SessionProgressEntry> = {};
    for (const [id, entry] of Object.entries(sessionsRaw as Record<string, unknown>)) {
      if (typeof id === 'string' && id.trim().length > 0) {
        sessions[id] = normalizeEntry(entry);
      }
    }
    return {
      state: {
        format: 'basscours.parcours-progress',
        version: 1,
        updatedAt:
          typeof parsed.updatedAt === 'string'
            ? parsed.updatedAt
            : new Date().toISOString(),
        sessions,
      },
      error: null,
    };
  } catch {
    return { state: null, error: 'Impossible de lire ce fichier JSON.' };
  }
}
