import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Loader2,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { GalluAvatar, GalluTip } from '../../components/GalluGuide';
import {
  clearCustomCourseDataset,
  exportCourseDatasetJson,
  loadCustomCourseDataset,
  parseCourseDatasetJson,
  saveCustomCourseDataset,
} from './courseCustomStore';
import {
  computeGamificationSummary,
  WeekComparisonRow,
  XP_RULES,
} from './courseGamification';
import {
  ActiveCourseExerciseContext,
  asciiTabToAlphaTex,
  buildGalluModuleAdvice,
  buildLessonTransition,
  COURSE_HAR_SONGS,
  CourseDataset,
  CourseExercise,
  CourseSession,
  CourseWeek,
  DIFFICULTY_LEVEL_META,
  DifficultyTier,
  EXERCISE_STAGE_META,
  ExerciseStageRole,
  formatDurationSeconds,
  formatRepartitionKey,
  getShareableSongListText,
  REAL_SONG_ROADMAP,
  SESSION_TYPE_LABELS,
  shouldDisplayTextReference,
  VERIFICATION_LABELS,
} from './courseModel';
import {
  computeEstimatedSummary,
  CourseProgressState,
  ExerciseLevel,
  exportCourseProgressJson,
  getSessionProgress,
  parseCourseProgressJson,
  setExerciseLevel,
  toggleCriterionChecked,
  toggleExerciseCompleted,
  toggleExerciseSpeedDone,
  updateSessionDeclared,
} from './courseProgressStore';

export interface ActiveExercisePlaylistItem {
  ctx: ActiveCourseExerciseContext;
  exerciseIndex: number;
}

interface ParcoursViewProps {
  isActive: boolean;
  progress: CourseProgressState;
  onProgressChange: (updater: (prev: CourseProgressState) => CourseProgressState) => void;
  activeExercise: ActiveCourseExerciseContext | null;
  activeBpm: number;
  onChangeBpm: (bpm: number) => void;
  onSelectExercise: (
    ctx: ActiveCourseExerciseContext,
    playlist: ActiveExercisePlaylistItem[],
    initialBpm?: number
  ) => void;
  onExitExercise: () => void;
  onOpenCourseHarSong: (songId: number) => void;
  openingHarSongId: number | null;
  timerRunning: boolean;
  elapsedSeconds: number;
  onToggleTimer: (sessionId: string) => void;
  onResetTimer: () => void;
  resumeTriggerNonce: number;
}

type SessionStageTab = 'cours' | 'exercices' | 'bilan';

const MONTH_LABELS: Record<number, string> = {
  1: 'Mission 1 — Décollage & Riffs',
  2: 'Mission 2 — Machine à Groove',
  3: 'Mission 3 — Contretemps & Octaves',
  4: 'Mission 4 — Funk, Soul & Slap',
  5: 'Mission 5 — Syncopes & 7/4',
  6: 'Mission 6 — Scène & Autonomie',
};

function resolveSpeedLadder(paliers: number[], fallbackBpm: number | null): number[] {
  if (paliers && paliers.length >= 2) {
    return [...new Set(paliers)].sort((a, b) => a - b);
  }
  const target = Math.max(55, fallbackBpm ?? paliers?.[0] ?? 80);
  const raw = [
    Math.max(40, Math.round((target * 0.6) / 5) * 5),
    Math.max(45, Math.round((target * 0.75) / 5) * 5),
    Math.max(50, Math.round((target * 0.9) / 5) * 5),
    target,
  ];
  return [...new Set(raw)].sort((a, b) => a - b);
}

export function ParcoursView({
  isActive,
  progress,
  onProgressChange,
  activeExercise,
  activeBpm,
  onChangeBpm,
  onSelectExercise,
  onExitExercise,
  onOpenCourseHarSong,
  openingHarSongId,
  timerRunning,
  elapsedSeconds,
  onToggleTimer,
  onResetTimer,
  resumeTriggerNonce,
}: ParcoursViewProps) {
  const [hasActivated, setHasActivated] = useState(isActive);
  const [dataset, setDataset] = useState<CourseDataset | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [selectedWeekNum, setSelectedWeekNum] = useState<number>(1);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('S01-A1');
  const [stageTab, setStageTab] = useState<SessionStageTab>('exercices');
  const [difficultyFilter, setDifficultyFilter] = useState<0 | DifficultyTier>(0);
  const [stageRoleFilter, setStageRoleFilter] = useState<'all' | ExerciseStageRole>('all');
  const [expandedMonths, setExpandedMonths] = useState<Record<number, boolean>>({
    1: true,
    2: false,
    3: false,
    4: false,
    5: false,
    6: false,
  });
  const [showMetaDrawer, setShowMetaDrawer] = useState(false);
  const [showRoadmap, setShowRoadmap] = useState(false);
  const [showComparison, setShowComparison] = useState(false);
  const [compareSort, setCompareSort] = useState<'week' | 'percent' | 'xp' | 'time'>('week');
  const [galluToast, setGalluToast] = useState<{ title: string; message: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [hasCustomDataset, setHasCustomDataset] = useState(false);
  const [confirmResetCourse, setConfirmResetCourse] = useState(false);
  const [showGalluIntro, setShowGalluIntro] = useState(() => {
    try {
      return window.localStorage.getItem('basscours_hide_gallu_parcours_intro') !== '1';
    } catch {
      return true;
    }
  });
  const [editingWeekMeta, setEditingWeekMeta] = useState(false);
  const [editingSessionMeta, setEditingSessionMeta] = useState(false);
  const [editingExIdx, setEditingExIdx] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const importCourseRef = useRef<HTMLInputElement | null>(null);
  const lastHandledResumeNonceRef = useRef<number>(0);

  const showGalluCelebration = (title: string, message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setGalluToast({ title, message });
    toastTimerRef.current = window.setTimeout(() => {
      setGalluToast(null);
      toastTimerRef.current = null;
    }, 4200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isActive && !hasActivated) {
      setHasActivated(true);
    }
  }, [isActive, hasActivated]);

  // Load verified course JSON (or local customized version) on first Parcours activation
  useEffect(() => {
    if (!hasActivated) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    const custom = reloadNonce === 0 ? loadCustomCourseDataset() : null;
    if (custom) {
      setDataset(custom);
      setHasCustomDataset(true);
      setLoading(false);
      return;
    }

    const url = `${import.meta.env.BASE_URL}data/parcours-basse-v1.json`;
    fetch(url)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Erreur HTTP ${res.status} lors du chargement du parcours.`);
        }
        return res.json() as Promise<CourseDataset>;
      })
      .then((data) => {
        if (cancelled) return;
        if (data?.format !== 'basscours.parcours-basse' || !Array.isArray(data.weeks)) {
          throw new Error('Format de parcours inattendu.');
        }
        setDataset(data);
        setHasCustomDataset(false);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Impossible de charger le parcours.'
        );
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hasActivated, reloadNonce]);

  const weeksByMonth = useMemo(() => {
    const grouped = new Map<number, CourseWeek[]>();
    if (!dataset) return grouped;
    for (const w of dataset.weeks) {
      if (difficultyFilter !== 0 && (w.difficultyLevel ?? 1) !== difficultyFilter) {
        continue;
      }
      const list = grouped.get(w.mois) ?? [];
      list.push(w);
      grouped.set(w.mois, list);
    }
    return grouped;
  }, [dataset, difficultyFilter]);

  const activeWeek = useMemo<CourseWeek | null>(() => {
    if (!dataset) return null;
    return dataset.weeks.find((w) => w.semaine === selectedWeekNum) ?? dataset.weeks[0] ?? null;
  }, [dataset, selectedWeekNum]);

  const activeSessions = useMemo<CourseSession[]>(() => {
    if (!activeWeek) return [];
    return activeWeek.seanceFacultative
      ? [...activeWeek.seances, activeWeek.seanceFacultative]
      : activeWeek.seances;
  }, [activeWeek]);

  const activeSession = useMemo<CourseSession | null>(() => {
    if (activeSessions.length === 0) return null;
    return activeSessions.find((s) => s.id === selectedSessionId) ?? activeSessions[0];
  }, [activeSessions, selectedSessionId]);

  const summary = useMemo(() => {
    if (!dataset) return null;
    return computeEstimatedSummary(dataset, progress);
  }, [dataset, progress]);

  const gamification = useMemo(() => {
    if (!dataset) return null;
    return computeGamificationSummary(dataset, progress);
  }, [dataset, progress]);

  const sortedComparisons = useMemo<WeekComparisonRow[]>(() => {
    if (!gamification) return [];
    const rows = [...gamification.weekComparisons];
    if (compareSort === 'percent') rows.sort((a, b) => b.percent - a.percent || a.semaine - b.semaine);
    else if (compareSort === 'xp') rows.sort((a, b) => b.xpEarned - a.xpEarned || a.semaine - b.semaine);
    else if (compareSort === 'time') rows.sort((a, b) => b.practiceSeconds - a.practiceSeconds || a.semaine - b.semaine);
    else rows.sort((a, b) => a.semaine - b.semaine);
    return rows;
  }, [gamification, compareSort]);

  const nextIncompleteTarget = useMemo(() => {
    if (!dataset) return null;
    for (const week of dataset.weeks) {
      for (const s of week.seances) {
        if (!progress.sessions[s.id]?.declared.completed) {
          return { week, session: s };
        }
      }
    }
    return null;
  }, [dataset, progress]);

  const playablePlaylist = useMemo<ActiveExercisePlaylistItem[]>(() => {
    if (!activeWeek || !activeSession) return [];
    const items: ActiveExercisePlaylistItem[] = [];
    activeSession.exercices.forEach((ex, idx) => {
      const ladder = resolveSpeedLadder(ex.paliers, ex.tempoDepart ?? activeSession.tempoDepart);
      const startBpm = ex.tempoDepart ?? ladder[0] ?? activeSession.tempoDepart ?? 60;
      const alphaTex =
        ex.alphaTex && ex.alphaTex.trim().length > 0
          ? ex.alphaTex
          : ex.tabKind === 'ascii_tab'
          ? asciiTabToAlphaTex(
              ex.tablature,
              `${activeSession.id} — ${ex.nom}`,
              startBpm
            )
          : null;
      if (alphaTex) {
        items.push({
          exerciseIndex: idx,
          ctx: {
            weekNum: activeWeek.semaine,
            weekTitle: activeWeek.titre,
            sessionId: activeSession.id,
            sessionTitle: activeSession.titre,
            exerciseName: ex.nom,
            description: ex.description,
            tablature: ex.tablature,
            noteTab: ex.noteTab,
            repetitions: ex.repetitions,
            critereReussite: ex.critereReussite,
            paliers: ladder,
            activeBpm: startBpm,
            rappelSecurite: activeSession.rappelSecurite,
            positionMains: activeSession.positionMains,
            alphaTex,
            sourceSongId: ex.sourceSongId,
            barRange: ex.barRange,
            stageRole: ex.stageRole,
          },
        });
      }
    });
    return items;
  }, [activeWeek, activeSession]);

  // Honor external "Reprendre le parcours" trigger from HomeView
  useEffect(() => {
    if (
      dataset &&
      resumeTriggerNonce > 0 &&
      resumeTriggerNonce !== lastHandledResumeNonceRef.current &&
      nextIncompleteTarget
    ) {
      lastHandledResumeNonceRef.current = resumeTriggerNonce;
      setSelectedWeekNum(nextIncompleteTarget.week.semaine);
      setSelectedSessionId(nextIncompleteTarget.session.id);
      setExpandedMonths((prev) => ({ ...prev, [nextIncompleteTarget.week.mois]: true }));
      onExitExercise();
    }
  }, [dataset, resumeTriggerNonce, nextIncompleteTarget, onExitExercise]);

  const handleSelectWeek = (week: CourseWeek) => {
    setSelectedWeekNum(week.semaine);
    setSelectedSessionId(week.seances[0]?.id ?? '');
    setExpandedMonths((prev) => ({ ...prev, [week.mois]: true }));
    onExitExercise();
    setFeedback(null);
  };

  const handleSelectSession = (sessionId: string) => {
    if (sessionId === activeSession?.id) return;
    setSelectedSessionId(sessionId);
    onExitExercise();
    setFeedback(null);
  };

  const handleResumeNext = () => {
    if (!nextIncompleteTarget) return;
    const { week, session } = nextIncompleteTarget;
    setSelectedWeekNum(week.semaine);
    setSelectedSessionId(session.id);
    setExpandedMonths((prev) => ({ ...prev, [week.mois]: true }));
    onExitExercise();
    setFeedback(null);
  };

  const handleExportProgress = () => {
    const json = exportCourseProgressJson(progress);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bass-cours-progression-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ tone: 'ok', text: 'Progression exportée en JSON.' });
  };

  const handleImportProgressFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const { state, error } = parseCourseProgressJson(text);
    if (error || !state) {
      setFeedback({ tone: 'err', text: error ?? 'Échec de l’import.' });
      return;
    }
    onProgressChange(() => state);
    const count = Object.keys(state.sessions).length;
    setFeedback({
      tone: 'ok',
      text: `Progression importée (${count} séance(s) restaurée(s)).`,
    });
  };

  const applyDatasetMutation = (updater: (prev: CourseDataset) => CourseDataset) => {
    setDataset((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      saveCustomCourseDataset(next);
      setHasCustomDataset(true);
      return next;
    });
  };

  const handleDismissGalluIntro = () => {
    setShowGalluIntro(false);
    try {
      window.localStorage.setItem('basscours_hide_gallu_parcours_intro', '1');
    } catch {
      // Ignore
    }
  };

  const handleMoveWeek = (weekNum: number, delta: -1 | 1) => {
    applyDatasetMutation((prev) => {
      const idx = prev.weeks.findIndex((w) => w.semaine === weekNum);
      if (idx < 0) return prev;
      const target = idx + delta;
      if (target < 0 || target >= prev.weeks.length) return prev;
      const nextWeeks = [...prev.weeks];
      const [item] = nextWeeks.splice(idx, 1);
      nextWeeks.splice(target, 0, item);
      return { ...prev, weeks: nextWeeks };
    });
  };

  const handleAddWeek = () => {
    if (!dataset) return;
    const maxWeek = dataset.weeks.reduce((m, w) => Math.max(m, w.semaine), 0);
    const newNum = maxWeek + 1;
    const newSessionId = `S${String(newNum).padStart(2, '0')}-A1`;
    const newWeek: CourseWeek = {
      semaine: newNum,
      mois: activeWeek?.mois ?? 6,
      titre: 'Nouveau module personnalisé',
      theme: 'Définir le focus technique et le morceau cible',
      objectifsSemaine: ['Atteindre la régularité propre au tempo cible'],
      competencesSemaine: ['Personnalisé'],
      morceau: {
        nom: 'Morceau à associer (Songsterr ou bibliothèque)',
        categorie: 'C',
        type: 'extrait',
        note: 'Renseignez ici le lien ou la section à travailler.',
      },
      enregistrementHebdo: 'Enregistrer une prise propre de validation.',
      seances: [
        {
          id: newSessionId,
          titre: 'Séance 1 — Mise en place',
          estFacultative: false,
          sessionType: 'practice',
          dureeMin: 40,
          repartition: { echauffement: '5 min', exercices: '25 min', application: '10 min' },
          objectif: 'Définir un objectif clair et mesurable.',
          competence: 'Groove & précision',
          explication: 'Décrivez ici les points clés du morceau ou de la technique.',
          positionMains: 'Main détendue, alternance régulière index-majeur.',
          rappelSecurite: null,
          galluTip: 'Pense à isoler la mesure la plus délicate en boucle lente avant d’accélérer.',
          echauffement: [],
          exercices: [
            {
              nom: '1.1 — Nouvel exercice',
              description: 'Décrivez la consigne, la section du morceau et le point d’attention.',
              tablature: null,
              noteTab: null,
              tabKind: 'none',
              tempoDepart: 70,
              paliers: [60, 70, 80, 90],
              repetitions: '4 boucles propres',
              critereReussite: 'Régularité propre 3 fois de suite.',
            },
          ],
          tempoDepart: 70,
          paliersSeance: [60, 70, 80, 90],
          erreursFrequentes: [],
          criteresReussite: ['Passer l’exercice proprement au tempo cible'],
          application: 'Appliquer sur le morceau réel dans le lecteur intégré.',
          variantes: {
            facile: 'Ralentir de 15 %',
            normale: 'Tempo indiqué',
            difficile: 'Jouer sans regarder la partition',
          },
          ressource: null,
        },
      ],
      seanceFacultative: null,
    };
    applyDatasetMutation((prev) => ({ ...prev, weeks: [...prev.weeks, newWeek] }));
    setSelectedWeekNum(newNum);
    setSelectedSessionId(newSessionId);
    setExpandedMonths((prev) => ({ ...prev, [newWeek.mois]: true }));
    setEditingWeekMeta(true);
    setFeedback({ tone: 'ok', text: `Module S${String(newNum).padStart(2, '0')} ajouté.` });
  };

  const handleUpdateWeek = (weekNum: number, patch: Partial<CourseWeek>) => {
    applyDatasetMutation((prev) => ({
      ...prev,
      weeks: prev.weeks.map((w) => (w.semaine === weekNum ? { ...w, ...patch } : w)),
    }));
  };

  const handleMoveSession = (weekNum: number, sessionId: string, delta: -1 | 1) => {
    applyDatasetMutation((prev) => ({
      ...prev,
      weeks: prev.weeks.map((w) => {
        if (w.semaine !== weekNum) return w;
        const idx = w.seances.findIndex((s) => s.id === sessionId);
        if (idx < 0) return w;
        const target = idx + delta;
        if (target < 0 || target >= w.seances.length) return w;
        const nextSeances = [...w.seances];
        const [item] = nextSeances.splice(idx, 1);
        nextSeances.splice(target, 0, item);
        return { ...w, seances: nextSeances };
      }),
    }));
  };

  const handleUpdateSession = (
    weekNum: number,
    sessionId: string,
    updater: (s: CourseSession) => CourseSession
  ) => {
    applyDatasetMutation((prev) => ({
      ...prev,
      weeks: prev.weeks.map((w) => {
        if (w.semaine !== weekNum) return w;
        if (w.seanceFacultative?.id === sessionId) {
          return { ...w, seanceFacultative: updater(w.seanceFacultative) };
        }
        return {
          ...w,
          seances: w.seances.map((s) => (s.id === sessionId ? updater(s) : s)),
        };
      }),
    }));
  };

  const handleAddSession = (weekNum: number) => {
    if (!activeWeek) return;
    const nextIdx = activeWeek.seances.length + 1;
    const newId = `S${String(weekNum).padStart(2, '0')}-A${nextIdx}-${Date.now().toString(36).slice(-2)}`;
    const newSession: CourseSession = {
      id: newId,
      titre: `Séance ${nextIdx} — Atelier personnalisé`,
      estFacultative: false,
      sessionType: 'practice',
      dureeMin: 40,
      repartition: { echauffement: '5 min', exercices: '25 min', application: '10 min' },
      objectif: 'Travailler un passage précis ou une technique ciblée.',
      competence: 'Personnalisée',
      explication: 'Ajoutez ici vos notes de cours ou repères rythmiques.',
      positionMains: 'Posture détendue, alternance index-majeur.',
      rappelSecurite: null,
      echauffement: [],
      exercices: [
        {
          nom: `${nextIdx}.1 — Exercice principal`,
          description: 'Décrivez la cellule ou mesure à répéter en boucle.',
          tablature: null,
          noteTab: null,
          tabKind: 'none',
          tempoDepart: 70,
          paliers: [60, 70, 80, 90],
          repetitions: '4 boucles',
          critereReussite: 'Régularité propre au tempo cible.',
        },
      ],
      tempoDepart: 70,
      paliersSeance: [60, 70, 80, 90],
      erreursFrequentes: [],
      criteresReussite: ['Passage maîtrisé 3 fois de suite'],
      application: 'Appliquer sur le morceau de la semaine.',
      variantes: {
        facile: 'Tempo réduit de 15 %',
        normale: 'Tempo indiqué',
        difficile: 'Tempo réel + écoute active',
      },
      ressource: null,
    };
    applyDatasetMutation((prev) => ({
      ...prev,
      weeks: prev.weeks.map((w) =>
        w.semaine === weekNum ? { ...w, seances: [...w.seances, newSession] } : w
      ),
    }));
    setSelectedSessionId(newId);
    setEditingSessionMeta(true);
    setFeedback({ tone: 'ok', text: `Nouvelle séance ajoutée dans S${String(weekNum).padStart(2, '0')}.` });
  };

  const handleDeleteSession = (weekNum: number, sessionId: string) => {
    if (!activeWeek || activeWeek.seances.length <= 1) {
      setFeedback({ tone: 'err', text: 'Impossible de supprimer la dernière séance du module.' });
      return;
    }
    const remaining = activeWeek.seances.filter((s) => s.id !== sessionId);
    applyDatasetMutation((prev) => ({
      ...prev,
      weeks: prev.weeks.map((w) => {
        if (w.semaine !== weekNum) return w;
        if (w.seanceFacultative?.id === sessionId) {
          return { ...w, seanceFacultative: null };
        }
        return { ...w, seances: w.seances.filter((s) => s.id !== sessionId) };
      }),
    }));
    setSelectedSessionId(remaining[0]?.id ?? '');
    setEditingSessionMeta(false);
    setFeedback({ tone: 'ok', text: 'Séance supprimée.' });
  };

  const handleMoveExercise = (weekNum: number, sessionId: string, exIdx: number, delta: -1 | 1) => {
    handleUpdateSession(weekNum, sessionId, (s) => {
      const target = exIdx + delta;
      if (target < 0 || target >= s.exercices.length) return s;
      const next = [...s.exercices];
      const [item] = next.splice(exIdx, 1);
      next.splice(target, 0, item);
      return { ...s, exercices: next };
    });
    if (editingExIdx === exIdx) {
      setEditingExIdx(exIdx + delta);
    }
  };

  const handleUpdateExercise = (
    weekNum: number,
    sessionId: string,
    exIdx: number,
    patch: Partial<CourseExercise>
  ) => {
    handleUpdateSession(weekNum, sessionId, (s) => ({
      ...s,
      exercices: s.exercices.map((ex, i) => (i === exIdx ? { ...ex, ...patch } : ex)),
    }));
  };

  const handleAddExercise = (weekNum: number, sessionId: string) => {
    const nextIdx = activeSession?.exercices.length ?? 0;
    const newEx: CourseExercise = {
      nom: `${nextIdx + 1} — Nouvel exercice`,
      description: 'Décrivez la consigne, la section du morceau et l’objectif rythmique.',
      tablature: null,
      noteTab: null,
      tabKind: 'none',
      tempoDepart: 70,
      paliers: [65, 75, 85, 95],
      repetitions: '4 boucles propres',
      critereReussite: '3 tours fluides sans erreur.',
      tip: '',
    };
    handleUpdateSession(weekNum, sessionId, (s) => ({
      ...s,
      exercices: [...s.exercices, newEx],
    }));
    setStageTab('exercices');
    setEditingExIdx(nextIdx);
  };

  const handleDeleteExercise = (weekNum: number, sessionId: string, exIdx: number) => {
    handleUpdateSession(weekNum, sessionId, (s) => ({
      ...s,
      exercices: s.exercices.filter((_, i) => i !== exIdx),
    }));
    if (editingExIdx === exIdx) setEditingExIdx(null);
  };

  const handleExportCourseJson = () => {
    if (!dataset) return;
    const json = exportCourseDatasetJson(dataset);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bass-cours-parcours-perso-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ tone: 'ok', text: 'Parcours personnalisé exporté en JSON.' });
  };

  const handleImportCourseFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const { dataset: imported, error } = parseCourseDatasetJson(text);
    if (error || !imported) {
      setFeedback({ tone: 'err', text: error ?? 'Échec de l’import du parcours.' });
      return;
    }
    saveCustomCourseDataset(imported);
    setDataset(imported);
    setHasCustomDataset(true);
    setSelectedWeekNum(imported.weeks[0]?.semaine ?? 1);
    setSelectedSessionId(imported.weeks[0]?.seances[0]?.id ?? '');
    setFeedback({ tone: 'ok', text: `Parcours importé (${imported.weeks.length} modules).` });
  };

  const handleResetCourseToDefault = () => {
    clearCustomCourseDataset();
    setConfirmResetCourse(false);
    setEditMode(false);
    setEditingWeekMeta(false);
    setEditingSessionMeta(false);
    setEditingExIdx(null);
    setReloadNonce((n) => n + 1);
    setFeedback({ tone: 'ok', text: 'Parcours réinitialisé à la version par défaut.' });
  };

  if (!hasActivated || loading) {
    return (
      <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-[#2b253d] bg-[#161320] p-8 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#c9a7eb]" />
        <p className="mt-3 text-sm font-medium text-white">
          Chargement du parcours Basse 6 mois…
        </p>
        <p className="mt-1 text-xs text-[#a39bb8]">26 semaines vérifiées et annotées</p>
      </div>
    );
  }

  if (loadError || !dataset || !activeWeek || !activeSession || !summary || !gamification) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-[#161320] p-8 text-center">
        <AlertTriangle className="mx-auto h-6 w-6 text-red-400" />
        <p className="mt-3 text-sm font-semibold text-white">
          Impossible d’ouvrir le Parcours
        </p>
        <p className="mt-1 text-xs text-[#a39bb8]">{loadError ?? 'Données incomplètes.'}</p>
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Réessayer
        </button>
      </div>
    );
  }

  const sessionProg = getSessionProgress(progress, activeSession.id);
  const resMeta = activeSession.ressource
    ? VERIFICATION_LABELS[activeSession.ressource.verificationStatus]
    : null;
  const totalMeasuredLive =
    summary.measuredTotalSeconds + (timerRunning ? elapsedSeconds : 0);

  const exercisesDoneCount = activeSession.exercices.filter((ex) =>
    Boolean(sessionProg.declared.exercisesCompleted[ex.nom])
  ).length;
  const criteriaDoneCount = activeSession.criteresReussite.filter((c) =>
    Boolean(sessionProg.declared.criteriaChecked[c])
  ).length;
  const lessonTransition = buildLessonTransition(dataset.weeks, activeWeek, activeSession);

  // =========================================================================
  // INTEGRATED 2-COLUMN EXERCISE RAIL (keeps user inside the active session)
  // =========================================================================
  if (activeExercise && activeExercise.sessionId === activeSession.id) {
    const playlistIdx = playablePlaylist.findIndex(
      (p) => p.ctx.exerciseName === activeExercise.exerciseName
    );
    const prevPlayable = playlistIdx > 0 ? playablePlaylist[playlistIdx - 1] : null;
    const nextPlayable =
      playlistIdx >= 0 && playlistIdx < playablePlaylist.length - 1
        ? playablePlaylist[playlistIdx + 1]
        : null;
    const isExerciseDone = Boolean(
      sessionProg.declared.exercisesCompleted[activeExercise.exerciseName]
    );
    const speedsDone =
      sessionProg.declared.exerciseSpeedsDone[activeExercise.exerciseName] ?? [];
    const ladder = activeExercise.paliers;
    const nextPendingBpm = ladder.find((b) => !speedsDone.includes(b)) ?? null;

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExitExercise}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-1.5 text-xs font-medium text-[#e3d1f7] transition-colors hover:border-[#8a4fd1] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Retour à {activeSession.id}
          </button>

          <div className="inline-flex items-center gap-2 rounded-lg border border-[#2b253d] bg-[#161320] px-2.5 py-1">
            <Clock className="h-3.5 w-3.5 text-[#a39bb8]" />
            <span className="font-['JetBrains_Mono'] text-xs font-semibold text-white tabular-nums">
              {formatDurationSeconds(
                timerRunning ? elapsedSeconds : sessionProg.measured.practiceSeconds
              )}
            </span>
            <button
              type="button"
              onClick={() => onToggleTimer(activeSession.id)}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-white ${
                timerRunning ? 'bg-amber-600 hover:bg-amber-500' : 'bg-[#663399] hover:bg-[#7b42b5]'
              }`}
            >
              {timerRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {timerRunning ? 'Stop' : 'Chrono'}
            </button>
            {timerRunning && (
              <button
                type="button"
                onClick={onResetTimer}
                title="Annuler le chrono en cours"
                aria-label="Annuler le chrono en cours"
                className="text-[#8f86a8] hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <article className="space-y-4 rounded-xl border border-[#2b253d] bg-[#161320] p-4">
          <div>
            <div className="font-['JetBrains_Mono'] text-[11px] text-[#c9a7eb]">
              S{String(activeWeek.semaine).padStart(2, '0')} · {activeSession.id}
            </div>
            <h2 className="mt-0.5 font-['Outfit'] text-lg font-bold text-white">
              {activeExercise.exerciseName}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#d6cfe6]">
              {activeExercise.description}
            </p>
          </div>

          <div className="space-y-2 border-t border-[#2b253d] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">
                Paliers de vitesse ({speedsDone.length}/{ladder.length} validés)
              </span>
              {nextPendingBpm && Math.round(activeBpm) !== nextPendingBpm && (
                <button
                  type="button"
                  onClick={() => onChangeBpm(nextPendingBpm)}
                  className="text-[11px] font-medium text-[#e3c28d] hover:underline"
                >
                  Tester {nextPendingBpm} BPM
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {ladder.map((bpm) => {
                const isSelected = Math.round(activeBpm) === bpm;
                const isValidated = speedsDone.includes(bpm);
                return (
                  <div
                    key={bpm}
                    className={`flex items-center justify-between rounded-lg border transition-colors ${
                      isSelected
                        ? 'border-[#8a4fd1] bg-[#663399]/35'
                        : isValidated
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : 'border-[#2b253d] bg-[#0d0b12] hover:border-[#5a4b80]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onChangeBpm(bpm)}
                      aria-pressed={isSelected}
                      className="flex-1 px-2.5 py-1.5 text-left font-['JetBrains_Mono'] text-[11px] font-semibold text-white tabular-nums"
                      title={`Appliquer immédiatement ${bpm} BPM`}
                    >
                      {bpm}
                    </button>
                    <button
                      type="button"
                      aria-label={
                        isValidated
                          ? `Retirer la validation ${bpm} BPM`
                          : `Valider le palier ${bpm} BPM`
                      }
                      aria-pressed={isValidated}
                      onClick={() => {
                        const wasDone = speedsDone.includes(bpm);
                        onProgressChange((prev) =>
                          toggleExerciseSpeedDone(
                            prev,
                            activeSession.id,
                            activeExercise.exerciseName,
                            bpm
                          )
                        );
                        if (!wasDone) {
                          showGalluCelebration(
                            `+${XP_RULES.speedTier} XP · Palier ${bpm} BPM`,
                            'Propre ! Continue sur cette lancée ou passe au palier suivant.'
                          );
                        }
                      }}
                      className={`mr-1.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        isValidated
                          ? 'border-emerald-400 bg-emerald-500 text-white'
                          : 'border-[#4a3f66] text-transparent hover:border-[#8a4fd1]'
                      }`}
                    >
                      <Check className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-[#8f86a8]">
              Clique sur un chiffre pour changer le rythme aussitôt. Coche la case une fois le palier propre.
            </p>
          </div>

          {activeExercise.rappelSecurite && (
            <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 p-2.5 text-[11px] text-amber-100">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>{activeExercise.rappelSecurite}</span>
            </div>
          )}

          <div className="space-y-1.5 border-t border-[#2b253d] pt-3 text-xs">
            {activeExercise.repetitions && (
              <div>
                <span className="text-[#8f86a8]">Répétitions : </span>
                <span className="text-white">{activeExercise.repetitions}</span>
              </div>
            )}
            {activeExercise.critereReussite && (
              <div>
                <span className="text-[#8f86a8]">Objectif : </span>
                <span className="text-emerald-300">{activeExercise.critereReussite}</span>
              </div>
            )}
            {activeExercise.positionMains && (
              <details className="pt-1 text-[11px] text-[#b8b0cc]">
                <summary className="cursor-pointer font-medium text-[#c9a7eb] hover:text-white">
                  Position des mains (texte)
                </summary>
                <p className="mt-1.5 leading-relaxed">{activeExercise.positionMains}</p>
              </details>
            )}
          </div>

          <GalluTip
            compact
            pose="play"
            title="Gallu · Décompte automatique actif"
            message="Appuie sur Lecture : tu as 4 temps de décompte avant la première note. Quand ce passage technique passe 3 fois détendu, enchaîne sur une section déjà acquise pour reposer la main."
          />

          <button
            type="button"
            onClick={() => {
              onProgressChange((prev) =>
                toggleExerciseCompleted(prev, activeSession.id, activeExercise.exerciseName)
              );
              if (!isExerciseDone) {
                showGalluCelebration(
                  `+${XP_RULES.exercise} XP · Exercice validé`,
                  `Bravo ! « ${activeExercise.exerciseName} » est acquis.`
                );
              }
            }}
            aria-pressed={isExerciseDone}
            className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
              isExerciseDone
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'bg-[#663399] text-white hover:bg-[#7b42b5]'
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            {isExerciseDone ? 'Exercice terminé' : 'Marquer cet exercice fait'}
          </button>

          {playablePlaylist.length > 1 && (
            <div className="flex items-center justify-between gap-2 border-t border-[#2b253d] pt-3">
              <button
                type="button"
                disabled={!prevPlayable}
                onClick={() =>
                  prevPlayable && onSelectExercise(prevPlayable.ctx, playablePlaylist)
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3 py-1.5 text-xs font-medium text-[#ede9f5] hover:border-[#8a4fd1] disabled:opacity-35"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Précédent
              </button>
              <span className="font-['JetBrains_Mono'] text-[11px] text-[#a39bb8] tabular-nums">
                {playlistIdx + 1} / {playablePlaylist.length}
              </span>
              <button
                type="button"
                disabled={!nextPlayable}
                onClick={() =>
                  nextPlayable && onSelectExercise(nextPlayable.ctx, playablePlaylist)
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3 py-1.5 text-xs font-medium text-[#ede9f5] hover:border-[#8a4fd1] disabled:opacity-35"
              >
                Suivant
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {playablePlaylist.length > 1 && (
            <div className="space-y-1 border-t border-[#2b253d] pt-3">
              <div className="text-[11px] font-medium text-[#8f86a8]">
                Exercices jouables de {activeSession.id}
              </div>
              {playablePlaylist.map((item) => {
                const isCurrent = item.ctx.exerciseName === activeExercise.exerciseName;
                const done = Boolean(
                  sessionProg.declared.exercisesCompleted[item.ctx.exerciseName]
                );
                return (
                  <button
                    key={item.ctx.exerciseName}
                    type="button"
                    onClick={() => onSelectExercise(item.ctx, playablePlaylist)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isCurrent
                        ? 'bg-[#663399]/35 font-medium text-white'
                        : 'text-[#b8b0cc] hover:bg-[#1e1a2b] hover:text-white'
                    }`}
                  >
                    <span className="truncate">{item.ctx.exerciseName}</span>
                    {done && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />}
                  </button>
                );
              })}
            </div>
          )}
        </article>
        {galluToast && (
          <div
            className="fixed bottom-5 right-5 z-40 flex max-w-sm items-center gap-3 rounded-xl border border-[#8a4fd1]/60 bg-[#181424]/95 p-3.5 shadow-2xl backdrop-blur-sm"
            role="status"
            aria-live="polite"
          >
            <GalluAvatar size="sm" pose="coach" />
            <div className="min-w-0 flex-1">
              <div className="font-['Outfit'] text-xs font-bold text-[#f3dec0]">
                {galluToast.title}
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-[#d6cfe6]">
                {galluToast.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGalluToast(null)}
              className="text-[10px] text-[#8f86a8] hover:text-white"
              aria-label="Fermer"
            >
              OK
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-['Outfit'] text-2xl font-bold tracking-tight text-white [text-wrap:balance]">
            Parcours Basse
          </h1>
          <p className="mt-1 text-xs text-[#a39bb8]">
            {summary.declaredCompletedObligatory}/{summary.totalObligatory} séances validées (déclaré) ·{' '}
            {formatDurationSeconds(totalMeasuredLive)} (mesuré) · {summary.estimatedPercent}% estimé
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowComparison((v) => !v)}
            aria-expanded={showComparison}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              showComparison
                ? 'border-[#8a4fd1] bg-[#663399]/30 text-white'
                : 'border-[#2b253d] bg-[#161320] text-[#d6cfe6] hover:border-[#663399] hover:text-white'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5 text-[#e3c28d]" />
            Avancement & Badges
          </button>

          <button
            type="button"
            onClick={() => setShowRoadmap((v) => !v)}
            aria-expanded={showRoadmap}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              showRoadmap
                ? 'border-[#8a4fd1] bg-[#663399]/30 text-white'
                : 'border-[#2b253d] bg-[#161320] text-[#d6cfe6] hover:border-[#663399] hover:text-white'
            }`}
          >
            <Compass className="h-3.5 w-3.5 text-[#c9a7eb]" />
            Morceaux réels
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !editMode;
              setEditMode(next);
              if (!next) {
                setEditingWeekMeta(false);
                setEditingSessionMeta(false);
                setEditingExIdx(null);
              }
            }}
            aria-pressed={editMode}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              editMode
                ? 'border-[#e3c28d] bg-[#e3c28d]/15 text-[#f3dec0]'
                : 'border-[#2b253d] bg-[#161320] text-[#d6cfe6] hover:border-[#663399] hover:text-white'
            }`}
          >
            <Pencil className="h-3.5 w-3.5" />
            {editMode ? 'Terminer édition' : 'Personnaliser'}
          </button>

          <button
            type="button"
            onClick={() => setShowMetaDrawer((v) => !v)}
            aria-expanded={showMetaDrawer}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs font-medium text-[#d6cfe6] transition-colors hover:border-[#663399] hover:text-white whitespace-nowrap"
          >
            Sources & sauvegarde
            {showMetaDrawer ? (
              <ChevronUp className="h-3.5 w-3.5 text-[#a39bb8]" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-[#a39bb8]" />
            )}
          </button>

          {nextIncompleteTarget && (
            <button
              type="button"
              onClick={handleResumeNext}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7b42b5] whitespace-nowrap"
            >
              Reprendre {nextIncompleteTarget.session.id}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </section>

      {/* Compact Real Gamification Strip */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#2b253d] bg-[#161320] px-5 py-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <GalluAvatar size="md" pose="play" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-['Outfit'] text-sm font-bold text-white">
                Niveau {gamification.levelInfo.level} · {gamification.levelInfo.title}
              </span>
              <span className="font-['JetBrains_Mono'] text-xs text-[#e3c28d] tabular-nums">
                {gamification.totalXp} XP
                {gamification.levelInfo.nextLevelXp !== null
                  ? ` / ${gamification.levelInfo.nextLevelXp}`
                  : ' (max)'}
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full max-w-md overflow-hidden rounded-full bg-[#2b253d]">
              <div
                className="h-full rounded-full bg-[#8a4fd1] transition-all duration-300"
                style={{ width: `${gamification.levelInfo.progressPercent}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs">
          <div className="flex items-center gap-1.5 text-[#d6cfe6]">
            <Flame className="h-4 w-4 text-amber-300" />
            <span className="font-['JetBrains_Mono'] font-semibold text-white tabular-nums">
              {gamification.streakDays}
            </span>
            <span className="text-[#a39bb8]">j de série</span>
          </div>
          <div className="flex items-center gap-1.5 text-[#d6cfe6]">
            <Trophy className="h-4 w-4 text-[#e3c28d]" />
            <span className="font-['JetBrains_Mono'] font-semibold text-white tabular-nums">
              {gamification.unlockedBadgesCount}/{gamification.badges.length}
            </span>
            <span className="text-[#a39bb8]">badges</span>
          </div>
          <button
            type="button"
            onClick={() => setShowComparison((v) => !v)}
            className="text-xs font-medium text-[#c9a7eb] hover:text-white hover:underline whitespace-nowrap"
          >
            {showComparison ? 'Masquer le détail' : 'Comparer les leçons'}
          </button>
        </div>
      </section>

      {/* Comparison & Badges Drawer */}
      {showComparison && (
        <section className="space-y-5 rounded-xl border border-[#3a3154] bg-[#161320] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2b253d] pb-3">
            <div className="flex items-center gap-3">
              <GalluAvatar size="sm" pose="coach" />
              <div>
                <h2 className="font-['Outfit'] text-base font-bold text-white">
                  Comparaison des leçons & Badges réels
                </h2>
                <p className="text-xs text-[#a39bb8]">
                  Calculé uniquement sur tes validations réelles (+{XP_RULES.speedTier} XP palier, +{XP_RULES.exercise} XP exercice, +{XP_RULES.session} XP séance, +{XP_RULES.fullWeekBonus} XP module bouclé).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowComparison(false)}
              className="rounded-lg border border-[#2b253d] px-2.5 py-1 text-xs text-[#a39bb8] hover:text-white"
            >
              Fermer
            </button>
          </div>

          {/* Badges grid */}
          <div>
            <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-white">
              <Award className="h-4 w-4 text-[#e3c28d]" />
              Badges ({gamification.unlockedBadgesCount}/{gamification.badges.length})
            </div>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              {gamification.badges.map((b) => (
                <div
                  key={b.id}
                  className={`rounded-lg border p-3 text-xs ${
                    b.unlocked
                      ? 'border-[#e3c28d]/50 bg-[#e3c28d]/10'
                      : 'border-[#2b253d] bg-[#0d0b12]/60 opacity-80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`font-['Outfit'] font-semibold ${
                        b.unlocked ? 'text-[#f3dec0]' : 'text-[#cfc8df]'
                      }`}
                    >
                      {b.title}
                    </span>
                    <span className="font-['JetBrains_Mono'] text-[10px] text-[#a39bb8] tabular-nums">
                      {b.current}/{b.target}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#a39bb8]">
                    {b.description}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Cross-Lesson Comparison */}
          <div className="border-t border-[#2b253d] pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-white">
                Avancement comparé des {gamification.weekComparisons.length} leçons
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-[#2b253d] bg-[#0d0b12] p-0.5 text-[11px]">
                {(
                  [
                    ['week', 'Ordre'],
                    ['percent', '% fait'],
                    ['xp', 'XP'],
                    ['time', 'Temps'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setCompareSort(k)}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      compareSort === k
                        ? 'bg-[#663399] text-white'
                        : 'text-[#a39bb8] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-[#2b253d]/70 rounded-lg border border-[#2b253d] bg-[#0d0b12]/50">
              {sortedComparisons.map((row) => (
                <button
                  key={row.semaine}
                  type="button"
                  onClick={() => {
                    const target = dataset.weeks.find((w) => w.semaine === row.semaine);
                    if (target) {
                      handleSelectWeek(target);
                      setShowComparison(false);
                    }
                  }}
                  className="grid w-full grid-cols-[minmax(0,1.4fr)_120px_70px_70px_75px] items-center gap-3 px-3.5 py-2 text-left text-xs transition-colors hover:bg-[#1e1a2b]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-white">
                      <span className="font-['JetBrains_Mono'] text-[#c9a7eb] tabular-nums">
                        S{String(row.semaine).padStart(2, '0')}
                      </span>{' '}
                      {row.titre}
                    </div>
                    <div className="truncate text-[10px] text-[#8f86a8]">
                      Mois {row.mois} · {row.completedSessions}/{row.totalSessions} séances · {row.exercisesDone}/{row.exercisesTotal} ex. · {row.speedsDone}/{row.speedsTotal} paliers
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#2b253d]">
                      <div
                        className={`h-full rounded-full ${
                          row.status === 'termine'
                            ? 'bg-emerald-500'
                            : row.status === 'en_cours'
                            ? 'bg-[#8a4fd1]'
                            : 'bg-[#3a3154]'
                        }`}
                        style={{ width: `${row.percent}%` }}
                      />
                    </div>
                    <span className="w-8 text-right font-['JetBrains_Mono'] text-[11px] text-white tabular-nums">
                      {row.percent}%
                    </span>
                  </div>
                  <span className="text-right font-['JetBrains_Mono'] text-[11px] text-[#e3c28d] tabular-nums">
                    {row.xpEarned} XP
                  </span>
                  <span className="text-right font-['JetBrains_Mono'] text-[11px] text-[#b8b0cc] tabular-nums">
                    {row.avgConfidence !== null ? `${row.avgConfidence}/5` : '—'}
                  </span>
                  <span className="text-right font-['JetBrains_Mono'] text-[11px] text-[#a39bb8] tabular-nums">
                    {row.practiceSeconds > 0 ? formatDurationSeconds(row.practiceSeconds) : '—'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Discreet Gallu Parcours Presentation Banner */}
      {showGalluIntro ? (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#2b253d] bg-[#161320] px-5 py-4">
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <GalluAvatar size="md" pose="coach" />
            <div className="min-w-0">
              <div className="font-['Outfit'] text-sm font-semibold text-white">
                Gallu · Ton coach de groove
              </div>
              <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-[#c9c2d8]">
                Ici, chaque leçon suit une logique simple : isoler un geste technique à vitesse lente, puis l’assembler avec des éléments plus faciles ou déjà acquis pour jouer le morceau entier (comme{' '}
                <span className="font-medium text-white">Bill Withers — Lovely Day</span> en S21). Chaque exercice s’ouvre avec un décompte automatique avant de jouer, et tu peux tout réorganiser avec <span className="text-[#e3c28d]">Personnaliser</span>.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRoadmap(true)}
              className="rounded-lg border border-[#3a3154] bg-[#1e1a2b] px-3 py-1.5 text-xs font-medium text-[#e3d1f7] hover:border-[#8a4fd1] whitespace-nowrap"
            >
              Liste des morceaux
            </button>
            <button
              type="button"
              onClick={handleDismissGalluIntro}
              className="rounded-lg px-2.5 py-1.5 text-xs text-[#8f86a8] hover:bg-[#1e1a2b] hover:text-white"
            >
              Masquer
            </button>
          </div>
        </section>
      ) : (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowGalluIntro(true)}
            className="inline-flex items-center gap-1.5 text-[11px] text-[#8f86a8] hover:text-[#c9a7eb]"
          >
            <GalluAvatar size="sm" pose="coach" className="h-5 w-5 rounded" />
            Présentation du parcours par Gallu
          </button>
        </div>
      )}

      {/* Real-Song 6-Phase Roadmap Panel */}
      {showRoadmap && (
        <section className="space-y-4 rounded-xl border border-[#3a3154] bg-[#161320] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2b253d] pb-3">
            <div>
              <h2 className="font-['Outfit'] text-base font-bold text-white">
                Feuille de route progressive · Morceaux réels
              </h2>
              <p className="mt-1 text-xs text-[#a39bb8]">
                Progression structurée en 6 phases (pulse → syncopes → accords → 16es → soul/disco → endurance). Les morceaux{' '}
                <span className="text-[#e3c28d]">intégrés</span> s’ouvrent en un clic ; les autres peuvent être ajoutés librement depuis Songsterr via Importer.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const text = getShareableSongListText();
                  void navigator.clipboard?.writeText(text).then(
                    () =>
                      setFeedback({
                        tone: 'ok',
                        text: 'Liste des morceaux copiée ! Tu peux me partager les titres Songsterr que tu récupères.',
                      }),
                    () =>
                      setFeedback({
                        tone: 'err',
                        text: 'Copie automatique indisponible dans ce navigateur.',
                      })
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#3a3154] bg-[#1e1a2b] px-3 py-1.5 text-xs font-medium text-[#e3d1f7] hover:border-[#8a4fd1] hover:text-white whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5" />
                Copier la liste
              </button>
              <button
                type="button"
                onClick={() => setShowRoadmap(false)}
                className="rounded-lg border border-[#2b253d] px-2.5 py-1 text-xs text-[#a39bb8] hover:text-white"
              >
                Fermer
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {REAL_SONG_ROADMAP.map((phase) => (
              <div
                key={phase.month}
                className="flex flex-col rounded-xl border border-[#2b253d] bg-[#0d0b12]/70 p-4"
              >
                <div className="font-['JetBrains_Mono'] text-[10px] font-semibold uppercase tracking-wide text-[#c9a7eb]">
                  Mois {phase.month}
                </div>
                <h3 className="mt-1 font-['Outfit'] text-sm font-semibold text-white">
                  {phase.title}
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-[#a39bb8]">
                  {phase.skillFocus}
                </p>
                <div className="mt-3 flex-1 space-y-2 border-t border-[#2b253d]/80 pt-3">
                  {phase.songs.map((song) => (
                    <div
                      key={`${phase.month}-${song.title}`}
                      className="flex items-start justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-white">
                          {song.title}{' '}
                          <span className="font-normal text-[#8f86a8]">· {song.artist}</span>
                        </div>
                        <div className="text-[10px] text-[#a39bb8]">
                          {song.weeks} · {song.bpm} BPM — {song.focus}
                        </div>
                      </div>
                      {song.courseHarSongId ? (
                        <button
                          type="button"
                          onClick={() => onOpenCourseHarSong(song.courseHarSongId!)}
                          className="shrink-0 rounded-md bg-[#663399]/35 px-2 py-1 text-[10px] font-semibold text-[#e3d1f7] hover:bg-[#663399] hover:text-white whitespace-nowrap"
                          title="Ouvrir directement ce morceau inclus"
                        >
                          Ouvrir
                        </button>
                      ) : song.songsterrSearch ? (
                        <a
                          href={`https://www.songsterr.com/?pattern=${encodeURIComponent(song.songsterrSearch)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#2b253d] bg-[#161320] px-2 py-1 text-[10px] text-[#b8b0cc] hover:border-[#8a4fd1] hover:text-white whitespace-nowrap"
                          title="Chercher ce morceau sur Songsterr pour l'importer"
                        >
                          Songsterr
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
            feedback.tone === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/35 bg-red-500/10 text-red-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="ml-4 text-[11px] opacity-80 hover:opacity-100"
          >
            Fermer
          </button>
        </div>
      )}

      {showMetaDrawer && (
        <section className="space-y-4 rounded-xl border border-[#2b253d] bg-[#161320] p-5 text-xs text-[#d6cfe6]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] pb-3">
            <div>
              <h2 className="font-['Outfit'] text-sm font-semibold text-white">
                Sauvegarde de votre progression
              </h2>
              <p className="mt-0.5 text-[11px] text-[#a39bb8]">
                Stockée en local (séances, exercices, paliers de vitesse, critères et notes).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportProgress}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3 py-1.5 text-xs font-medium text-[#ede9f5] hover:border-[#663399]"
              >
                <Download className="h-3.5 w-3.5 text-[#c9a7eb]" />
                Exporter JSON
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3 py-1.5 text-xs font-medium text-[#ede9f5] hover:border-[#663399]"
              >
                <Upload className="h-3.5 w-3.5 text-[#c9a7eb]" />
                Importer JSON
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  void handleImportProgressFile(e.target.files?.[0] ?? null);
                  e.currentTarget.value = '';
                }}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2b253d] pt-3">
            <div>
              <h2 className="font-['Outfit'] text-sm font-semibold text-white">
                Structure personnalisée du parcours
                {hasCustomDataset && (
                  <span className="ml-2 text-[11px] font-normal text-[#e3c28d]">
                    (modifications locales actives)
                  </span>
                )}
              </h2>
              <p className="mt-0.5 text-[11px] text-[#a39bb8]">
                Exportez, importez ou réinitialisez vos semaines, séances et exercices personnalisés.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportCourseJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3 py-1.5 text-xs font-medium text-[#ede9f5] hover:border-[#663399]"
              >
                <Download className="h-3.5 w-3.5 text-[#e3c28d]" />
                Exporter parcours
              </button>
              <button
                type="button"
                onClick={() => importCourseRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3 py-1.5 text-xs font-medium text-[#ede9f5] hover:border-[#663399]"
              >
                <Upload className="h-3.5 w-3.5 text-[#e3c28d]" />
                Importer parcours
              </button>
              <input
                ref={importCourseRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  void handleImportCourseFile(e.target.files?.[0] ?? null);
                  e.currentTarget.value = '';
                }}
              />
              {hasCustomDataset &&
                (confirmResetCourse ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleResetCourseToDefault}
                      className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
                    >
                      Confirmer
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetCourse(false)}
                      className="rounded-lg border border-[#2b253d] px-2.5 py-1.5 text-xs text-[#a39bb8] hover:text-white"
                    >
                      Annuler
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmResetCourse(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Réinitialiser
                  </button>
                ))}
            </div>
          </div>

          <div className="grid gap-4 border-t border-[#2b253d] pt-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                Traçabilité & contenu
              </h3>
              <p className="text-[#a39bb8]">
                Les exercices jouables s’ouvrent directement dans alphaTab. Les 31 morceaux réels des packs HAR sont reliés directement aux semaines S01–S26, avec de vrais extraits de basse vérifiés (accordages EADG, Eb et D standard, ainsi que le 7/4 de Money).
              </p>
            </div>
            <div className="space-y-1.5">
              <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                Corrections d’audit ({dataset.metadata.auditFixesCount})
              </h3>
              <ul className="max-h-36 list-disc space-y-1 overflow-y-auto pl-4 text-[#b8b0cc]">
                {dataset.metadata.auditFixesSample.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* 2-Column Layout: Months/Weeks sidebar + 3-Stage Session Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[268px_minmax(0,1fr)] lg:items-start">
        <aside className="rounded-xl border border-[#2b253d] bg-[#161320] p-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-110px)] lg:overflow-y-auto">
          {/* 5-Level Difficulty Filter */}
          <div className="mb-3 border-b border-[#2b253d]/70 pb-3">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-[#a39bb8]">
                Filtrer par niveau
              </span>
              {difficultyFilter !== 0 && (
                <button
                  type="button"
                  onClick={() => setDifficultyFilter(0)}
                  className="text-[10px] text-[#c9a7eb] hover:text-white"
                >
                  Tout voir
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setDifficultyFilter(0)}
                className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition-colors ${
                  difficultyFilter === 0
                    ? 'border-[#8a4fd1] bg-[#663399]/35 text-white'
                    : 'border-[#2b253d] bg-[#0d0b12] text-[#a39bb8] hover:text-white'
                }`}
              >
                Tous
              </button>
              {([1, 2, 3, 4, 5] as DifficultyTier[]).map((lvl) => {
                const meta = DIFFICULTY_LEVEL_META[lvl];
                const active = difficultyFilter === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    title={`${meta.label} — ${meta.desc}`}
                    onClick={() => setDifficultyFilter(active ? 0 : lvl)}
                    className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition-colors ${
                      active
                        ? meta.toneClass
                        : 'border-[#2b253d] bg-[#0d0b12] text-[#a39bb8] hover:text-white'
                    }`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            {Array.from(weeksByMonth.entries())
              .sort(([a], [b]) => a - b)
              .map(([month, weeks]) => {
                const isOpen = difficultyFilter !== 0 || (expandedMonths[month] ?? false);
                const doneInMonth = weeks.reduce(
                  (acc, w) =>
                    acc +
                    w.seances.filter((s) => progress.sessions[s.id]?.declared.completed).length,
                  0
                );
                const totalInMonth = weeks.reduce((acc, w) => acc + w.seances.length, 0);

                return (
                  <div key={month} className="border-b border-[#2b253d]/60 pb-1 last:border-b-0">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMonths((prev) => ({ ...prev, [month]: !isOpen }))
                      }
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-white transition-colors hover:bg-[#1e1a2b]"
                    >
                      <span className="truncate">{MONTH_LABELS[month] ?? `Mois ${month}`}</span>
                      <span className="ml-2 flex shrink-0 items-center gap-1.5 font-['JetBrains_Mono'] text-[10px] text-[#a39bb8] tabular-nums">
                        {doneInMonth}/{totalInMonth}
                        {isOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="mt-0.5 space-y-0.5 pb-1 pl-1">
                        {weeks.map((week) => {
                          const done = week.seances.filter(
                            (s) => progress.sessions[s.id]?.declared.completed
                          ).length;
                          const isSelected = week.semaine === activeWeek.semaine;
                          const diffMeta = week.difficultyLevel
                            ? DIFFICULTY_LEVEL_META[week.difficultyLevel]
                            : null;
                          return (
                            <div key={week.semaine} className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setStageRoleFilter('all');
                                  handleSelectWeek(week);
                                }}
                                className={`flex min-w-0 flex-1 items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors ${
                                  isSelected
                                    ? 'bg-[#663399]/30 text-white'
                                    : 'text-[#c9c2d8] hover:bg-[#1e1a2b]'
                                }`}
                              >
                                <div className="min-w-0 pr-2">
                                  <div className="flex items-center gap-1.5 font-['JetBrains_Mono'] text-[10px] text-[#c9a7eb] tabular-nums">
                                    <span>S{String(week.semaine).padStart(2, '0')}</span>
                                    {diffMeta && (
                                      <span className={`rounded border px-1 py-0 text-[9px] font-medium ${diffMeta.toneClass}`}>
                                        {diffMeta.label}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 truncate text-xs">{week.titre}</div>
                                </div>
                                <span
                                  className={`shrink-0 font-['JetBrains_Mono'] text-[10px] tabular-nums ${
                                    done === week.seances.length
                                      ? 'text-emerald-300'
                                      : 'text-[#8f86a8]'
                                  }`}
                                >
                                  {done}/{week.seances.length}
                                </span>
                              </button>
                              {editMode && (
                                <div className="flex shrink-0 flex-col gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleMoveWeek(week.semaine, -1)}
                                    title="Monter ce module"
                                    aria-label="Monter ce module"
                                    className="rounded p-0.5 text-[#8f86a8] hover:bg-[#1e1a2b] hover:text-white"
                                  >
                                    <ArrowUp className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveWeek(week.semaine, 1)}
                                    title="Descendre ce module"
                                    aria-label="Descendre ce module"
                                    className="rounded p-0.5 text-[#8f86a8] hover:bg-[#1e1a2b] hover:text-white"
                                  >
                                    <ArrowDown className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
          {editMode && (
            <button
              type="button"
              onClick={handleAddWeek}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#3a3154] bg-[#0d0b12]/60 px-3 py-2 text-xs font-medium text-[#c9a7eb] hover:border-[#8a4fd1] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Ajouter un module
            </button>
          )}
        </aside>

        {/* Active Session */}
        <article className="min-w-0 rounded-xl border border-[#2b253d] bg-[#161320]">
          {/* Session Picker Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {activeSessions.map((sess) => {
                const isSelected = sess.id === activeSession.id;
                const done = progress.sessions[sess.id]?.declared.completed ?? false;
                const code = sess.id.split('-')[1] ?? sess.id;
                return (
                  <div key={sess.id} className="inline-flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => handleSelectSession(sess.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        isSelected
                          ? 'bg-[#663399] text-white'
                          : 'bg-[#1e1a2b] text-[#c9c2d8] hover:text-white'
                      }`}
                    >
                      {done && <Check className="h-3.5 w-3.5 text-emerald-300" />}
                      <span className="font-['JetBrains_Mono']">{code}</span>
                      {sess.estFacultative && (
                        <span className="text-[10px] opacity-80">facult.</span>
                      )}
                    </button>
                    {editMode && !sess.estFacultative && isSelected && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleMoveSession(activeWeek.semaine, sess.id, -1)}
                          title="Déplacer la séance à gauche"
                          className="rounded p-1 text-[#8f86a8] hover:bg-[#1e1a2b] hover:text-white"
                        >
                          <ArrowLeft className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveSession(activeWeek.semaine, sess.id, 1)}
                          title="Déplacer la séance à droite"
                          className="rounded p-1 text-[#8f86a8] hover:bg-[#1e1a2b] hover:text-white"
                        >
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
              {editMode && (
                <button
                  type="button"
                  onClick={() => handleAddSession(activeWeek.semaine)}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#3a3154] px-2.5 py-1.5 text-[11px] font-medium text-[#c9a7eb] hover:border-[#8a4fd1] hover:text-white whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" />
                  Séance
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs text-[#8f86a8]">
              <span>
                Semaine {String(activeWeek.semaine).padStart(2, '0')} · {activeWeek.titre}
              </span>
              {editMode && (
                <button
                  type="button"
                  onClick={() => setEditingWeekMeta((v) => !v)}
                  className="inline-flex items-center gap-1 rounded border border-[#3a3154] px-2 py-0.5 text-[11px] text-[#e3c28d] hover:border-[#e3c28d]"
                >
                  <Pencil className="h-2.5 w-2.5" />
                  Renommer
                </button>
              )}
            </div>
          </div>

          {/* Inline Week Editor */}
          {editMode && editingWeekMeta && (
            <div className="space-y-3 border-b border-[#2b253d] bg-[#120f1b] px-5 py-4 text-xs">
              <div className="grid gap-3 md:grid-cols-2">
                <label className="block">
                  <span className="text-[11px] text-[#a39bb8]">Titre du module (semaine)</span>
                  <input
                    type="text"
                    value={activeWeek.titre}
                    onChange={(e) => handleUpdateWeek(activeWeek.semaine, { titre: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#a39bb8]">Morceau cible associé</span>
                  <input
                    type="text"
                    value={activeWeek.morceau?.nom ?? ''}
                    onChange={(e) =>
                      handleUpdateWeek(activeWeek.semaine, {
                        morceau: {
                          ...(activeWeek.morceau ?? { nom: '' }),
                          nom: e.target.value,
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                  />
                </label>
              </div>
              <label className="block">
                <span className="text-[11px] text-[#a39bb8]">Thème & compétences</span>
                <input
                  type="text"
                  value={activeWeek.theme}
                  onChange={(e) => handleUpdateWeek(activeWeek.semaine, { theme: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#a39bb8]">Note / contexte pédagogique sur le morceau</span>
                <input
                  type="text"
                  value={activeWeek.morceau?.note ?? ''}
                  onChange={(e) =>
                    handleUpdateWeek(activeWeek.semaine, {
                      morceau: {
                        ...(activeWeek.morceau ?? { nom: '' }),
                        note: e.target.value,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                />
              </label>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setEditingWeekMeta(false)}
                  className="rounded-lg bg-[#663399] px-3 py-1 text-xs font-semibold text-white hover:bg-[#7b42b5]"
                >
                  OK
                </button>
              </div>
            </div>
          )}

          {/* Session Heading + Live Stopwatch + Validate */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#2b253d] px-5 py-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#a39bb8]">
                <span className="font-['JetBrains_Mono'] text-[#c9a7eb]">
                  {activeSession.id}
                </span>
                <span aria-hidden="true">·</span>
                <span>{SESSION_TYPE_LABELS[activeSession.sessionType]}</span>
                <span aria-hidden="true">·</span>
                <span className="font-['JetBrains_Mono'] tabular-nums">
                  {activeSession.dureeMin} min
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {exercisesDoneCount}/{activeSession.exercices.length} exercices faits
                </span>
              </div>
              <h2 className="mt-1 font-['Outfit'] text-xl font-bold text-white [text-wrap:balance]">
                {activeSession.titre}
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#c9c2d8]">
                {activeSession.objectif}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 rounded-lg border border-[#2b253d] bg-[#0d0b12]/70 px-3 py-1.5">
                <Clock className="h-3.5 w-3.5 text-[#a39bb8]" />
                <span className="font-['JetBrains_Mono'] text-xs font-semibold text-white tabular-nums">
                  {formatDurationSeconds(
                    timerRunning ? elapsedSeconds : sessionProg.measured.practiceSeconds
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleTimer(activeSession.id)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold text-white ${
                    timerRunning
                      ? 'bg-amber-600 hover:bg-amber-500'
                      : 'bg-[#663399] hover:bg-[#7b42b5]'
                  }`}
                >
                  {timerRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {timerRunning ? 'Stop' : 'Chrono'}
                </button>
                {timerRunning && (
                  <button
                    type="button"
                    onClick={onResetTimer}
                    title="Annuler le chrono en cours"
                    aria-label="Annuler le chrono en cours"
                    className="text-[#8f86a8] hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  const nextCompleted = !sessionProg.declared.completed;
                  onProgressChange((prev) =>
                    updateSessionDeclared(prev, activeSession.id, {
                      completed: nextCompleted,
                    })
                  );
                  if (nextCompleted) {
                    showGalluCelebration(
                      `+${XP_RULES.session} XP · Séance validée !`,
                      `Super session sur « ${activeSession.titre} ». Regarde la transition vers la suite !`
                    );
                  }
                }}
                aria-pressed={sessionProg.declared.completed}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  sessionProg.declared.completed
                    ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                    : 'border border-[#2b253d] bg-[#1e1a2b] text-[#ede9f5] hover:border-[#8a4fd1]'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {sessionProg.declared.completed ? 'Séance validée' : 'Valider la séance'}
              </button>

              {editMode && (
                <>
                  <button
                    type="button"
                    onClick={() => setEditingSessionMeta((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#e3c28d]/60 bg-[#e3c28d]/10 px-2.5 py-2 text-xs font-medium text-[#f3dec0] hover:bg-[#e3c28d]/20"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Éditer
                  </button>
                  {activeWeek.seances.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSession(activeWeek.semaine, activeSession.id)}
                      title="Supprimer cette séance"
                      aria-label="Supprimer cette séance"
                      className="rounded-lg border border-red-500/40 p-2 text-red-300 hover:bg-red-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Inline Session Editor */}
          {editMode && editingSessionMeta && (
            <div className="space-y-3 border-b border-[#2b253d] bg-[#120f1b] px-5 py-4 text-xs">
              <div className="grid gap-3 md:grid-cols-[1fr_110px]">
                <label className="block">
                  <span className="text-[11px] text-[#a39bb8]">Titre de la séance</span>
                  <input
                    type="text"
                    value={activeSession.titre}
                    onChange={(e) =>
                      handleUpdateSession(activeWeek.semaine, activeSession.id, (s) => ({
                        ...s,
                        titre: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#a39bb8]">Durée (min)</span>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={activeSession.dureeMin}
                    onChange={(e) =>
                      handleUpdateSession(activeWeek.semaine, activeSession.id, (s) => ({
                        ...s,
                        dureeMin: Math.max(5, Math.min(240, Number(e.target.value) || 30)),
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 font-['JetBrains_Mono'] text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                  />
                </label>
              </div>
              <label className="block">
                <span className="text-[11px] text-[#a39bb8]">Objectif de la séance</span>
                <textarea
                  rows={2}
                  value={activeSession.objectif}
                  onChange={(e) =>
                    handleUpdateSession(activeWeek.semaine, activeSession.id, (s) => ({
                      ...s,
                      objectif: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#a39bb8]">Explication enrichie</span>
                <textarea
                  rows={3}
                  value={activeSession.explication}
                  onChange={(e) =>
                    handleUpdateSession(activeWeek.semaine, activeSession.id, (s) => ({
                      ...s,
                      explication: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#a39bb8]">Conseil personnalisé de Gallu (affiché dans le module)</span>
                <textarea
                  rows={2}
                  value={activeSession.galluTip ?? ''}
                  placeholder="Laisser vide pour utiliser le conseil automatique"
                  onChange={(e) =>
                    handleUpdateSession(activeWeek.semaine, activeSession.id, (s) => ({
                      ...s,
                      galluTip: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-1.5 text-xs text-white placeholder:text-[#6d6487] focus:border-[#8a4fd1] focus:outline-none"
                />
              </label>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setEditingSessionMeta(false)}
                  className="rounded-lg bg-[#663399] px-3 py-1 text-xs font-semibold text-white hover:bg-[#7b42b5]"
                >
                  OK
                </button>
              </div>
            </div>
          )}

          {activeSession.rappelSecurite && (
            <div className="flex items-start gap-2.5 border-b border-[#2b253d] bg-amber-500/10 px-5 py-2.5 text-xs text-amber-100">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                <span className="font-semibold text-amber-200">Ergonomie : </span>
                {activeSession.rappelSecurite}
              </span>
            </div>
          )}

          {/* Target Song 5-Step Mastery Roadmap Banner */}
          {activeWeek.targetSongTitle && activeWeek.targetSongId && (
            <div className="border-b border-[#2b253d] bg-[#141022] px-5 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#c9a7eb]">
                    <span className="font-semibold uppercase tracking-wide text-[#e3c28d]">
                      Objectif du module
                    </span>
                    {activeWeek.difficultyLevel && (
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          DIFFICULTY_LEVEL_META[activeWeek.difficultyLevel].toneClass
                        }`}
                      >
                        {DIFFICULTY_LEVEL_META[activeWeek.difficultyLevel].label}
                      </span>
                    )}
                    {activeWeek.targetSongBpm && (
                      <span className="font-['JetBrains_Mono'] text-[#a39bb8] tabular-nums">
                        {activeWeek.targetSongBpm} BPM
                      </span>
                    )}
                    {activeWeek.targetSongTuning && (
                      <span className="text-[#a39bb8]">· {activeWeek.targetSongTuning}</span>
                    )}
                  </div>
                  <div className="mt-0.5 font-['Outfit'] text-sm font-bold text-white">
                    Savoir jouer « {activeWeek.targetSongTitle} » —{' '}
                    <span className="font-normal text-[#c9c2d8]">{activeWeek.targetSongArtist}</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={openingHarSongId !== null}
                  onClick={() => onOpenCourseHarSong(activeWeek.targetSongId!)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#e3c28d] px-3.5 py-2 text-xs font-bold text-[#141022] transition-colors hover:bg-[#f0d3a4] disabled:opacity-60 whitespace-nowrap"
                >
                  {openingHarSongId === activeWeek.targetSongId ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  Morceau entier + Vidéo
                </button>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {(['base', 'build', 'section', 'full_groove', 'play_along'] as ExerciseStageRole[]).map(
                  (role) => {
                    const meta = EXERCISE_STAGE_META[role];
                    const matching = activeSession.exercices.find((e) => e.stageRole === role);
                    const done = matching
                      ? Boolean(sessionProg.declared.exercisesCompleted[matching.nom])
                      : false;
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => {
                          if (role === 'play_along' && activeWeek.targetSongId) {
                            onOpenCourseHarSong(activeWeek.targetSongId);
                            return;
                          }
                          setStageTab('exercices');
                          setStageRoleFilter(stageRoleFilter === role ? 'all' : role);
                        }}
                        className={`flex items-center justify-between gap-1 rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors ${
                          done
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                            : stageRoleFilter === role && stageTab === 'exercices'
                            ? meta.badgeClass
                            : 'border-[#2b253d] bg-[#0d0b12]/70 text-[#c9c2d8] hover:border-[#8a4fd1] hover:text-white'
                        }`}
                      >
                        <span className="truncate">{meta.shortLabel}</span>
                        {done && <Check className="h-3 w-3 shrink-0 text-emerald-300" />}
                      </button>
                    );
                  }
                )}
              </div>
            </div>
          )}

          {/* Clear 3-Stage Session Flow Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] bg-[#120f1b]/60 px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'cours' as SessionStageTab, label: '1. Mission & Cap' },
                {
                  id: 'exercices' as SessionStageTab,
                  label: `2. Pratique progressive (${exercisesDoneCount}/${activeSession.exercices.length})`,
                },
                {
                  id: 'bilan' as SessionStageTab,
                  label: `3. Évaluer mon résultat (${criteriaDoneCount}/${activeSession.criteresReussite.length})`,
                },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStageTab(t.id)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    stageTab === t.id
                      ? 'bg-[#663399] text-white'
                      : 'text-[#a39bb8] hover:bg-[#1e1a2b] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {activeWeek.morceau?.courseHarSongIds && activeWeek.morceau.courseHarSongIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {activeWeek.morceau.courseHarSongIds.map((songId) => {
                  const meta = COURSE_HAR_SONGS[songId];
                  if (!meta) return null;
                  const loadingThis = openingHarSongId === songId;
                  return (
                    <button
                      key={songId}
                      type="button"
                      disabled={openingHarSongId !== null}
                      onClick={() => onOpenCourseHarSong(songId)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#3a3154] bg-[#1e1a2b] px-3 py-1.5 text-[11px] font-medium text-[#e3d1f7] transition-colors hover:border-[#8a4fd1] hover:text-white disabled:opacity-60 whitespace-nowrap"
                    >
                      {loadingThis ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Music2 className="h-3 w-3 text-[#e3c28d]" />
                      )}
                      {meta.title}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Discreet Gallu Module Advisor */}
          <div className="px-5 pt-4">
            <GalluTip
              compact
              {...buildGalluModuleAdvice(activeWeek, activeSession, stageTab)}
            />
          </div>

          {/* STAGE 1: COURS */}
          {stageTab === 'cours' && (
            <div className="space-y-6 p-5 text-xs text-[#d6cfe6]">
              {/* Pedagogical Transition & Technique -> Full Song Bridge */}
              <div className="grid gap-3 rounded-xl border border-[#2b253d] bg-[#120f1b] p-4 md:grid-cols-3">
                <div>
                  <div className="text-[11px] font-semibold text-[#c9a7eb]">
                    1. Ce qui t’y amène
                  </div>
                  {lessonTransition.fromPrevTitle && (
                    <div className="mt-0.5 text-[11px] font-medium text-white">
                      {lessonTransition.fromPrevTitle}
                    </div>
                  )}
                  <p className="mt-1 text-[11px] leading-relaxed text-[#b8b0cc]">
                    {lessonTransition.fromPrevNote}
                  </p>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-[#e3c28d]">
                    2. Technique → Morceau entier
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-white">
                    Focus : {lessonTransition.techniqueFocus}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#b8b0cc]">
                    {lessonTransition.consolidationBridge}
                  </p>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-emerald-300">
                    3. Pont vers la suite
                  </div>
                  {lessonTransition.nextTitle && (
                    <div className="mt-0.5 text-[11px] font-medium text-white">
                      {lessonTransition.nextTitle}
                    </div>
                  )}
                  <p className="mt-1 text-[11px] leading-relaxed text-[#b8b0cc]">
                    {lessonTransition.nextNote}
                  </p>
                </div>
              </div>

              {activeSession.repartition && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-[#2b253d] pb-3 text-[11px] text-[#a39bb8]">
                  {Object.entries(activeSession.repartition).map(([k, v]) => (
                    <span key={k}>
                      {formatRepartitionKey(k)} :{' '}
                      <span className="font-['JetBrains_Mono'] text-white tabular-nums">{v}</span>
                    </span>
                  ))}
                </div>
              )}

              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                    Explication
                  </h3>
                  <p className="mt-1.5 leading-relaxed">{activeSession.explication}</p>
                </div>
                <div>
                  <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                    Position des mains
                  </h3>
                  <p className="mt-1.5 leading-relaxed">{activeSession.positionMains}</p>
                </div>
              </div>

              {activeSession.echauffement.length > 0 && (
                <div className="border-t border-[#2b253d] pt-4">
                  <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                    Échauffement recommandé
                  </h3>
                  <div className="mt-2 grid gap-3 md:grid-cols-2">
                    {activeSession.echauffement.map((w, idx) => (
                      <div key={idx} className="rounded-lg bg-[#0d0b12]/70 p-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold text-white">{w.nom}</span>
                          {w.duree && (
                            <span className="font-['JetBrains_Mono'] text-[11px] text-[#c9a7eb]">
                              {w.duree}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[#b8b0cc]">{w.contenu}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Multi-Level Paths */}
              <div className="border-t border-[#2b253d] pt-4">
                <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                  3 niveaux pour faire tout le contenu
                </h3>
                <div className="mt-2 grid gap-3 md:grid-cols-3">
                  {(['facile', 'normale', 'difficile'] as ExerciseLevel[]).map((lvl) => {
                    const selected =
                      (sessionProg.declared.exerciseLevels['__session__'] ?? 'normale') === lvl;
                    const label =
                      lvl === 'facile'
                        ? 'Facile (fondations)'
                        : lvl === 'normale'
                        ? 'Normale (recommandée)'
                        : 'Difficile (approfondir)';
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() =>
                          onProgressChange((prev) =>
                            setExerciseLevel(prev, activeSession.id, '__session__', lvl)
                          )
                        }
                        className={`rounded-lg border p-3 text-left transition-colors ${
                          selected
                            ? 'border-[#8a4fd1] bg-[#663399]/20'
                            : 'border-[#2b253d] bg-[#0d0b12]/60 hover:border-[#5a4b80]'
                        }`}
                      >
                        <div
                          className={`text-[11px] font-semibold ${
                            lvl === 'facile'
                              ? 'text-emerald-300'
                              : lvl === 'normale'
                              ? 'text-[#c9a7eb]'
                              : 'text-amber-300'
                          }`}
                        >
                          {label}
                        </div>
                        <p className="mt-1 text-[#c9c2d8]">{activeSession.variantes[lvl]}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeSession.erreursFrequentes.length > 0 && (
                <div className="border-t border-[#2b253d] pt-4">
                  <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                    Erreurs fréquentes à éviter
                  </h3>
                  <ul className="mt-2 space-y-2">
                    {activeSession.erreursFrequentes.map((err, i) => (
                      <li key={i}>
                        <div className="font-medium text-amber-200">{err.erreur}</div>
                        <div className="text-[#b8b0cc]">→ {err.solution}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {activeWeek.morceau?.note && (
                <div className="rounded-lg border border-[#2b253d] bg-[#0d0b12]/70 p-3 text-[11px] text-[#b8b0cc]">
                  <strong className="text-white">Répertoire de la semaine : </strong>
                  {activeWeek.morceau.nom} — {activeWeek.morceau.note}
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setStageTab('exercices')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5]"
                >
                  Passer aux exercices
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STAGE 2: EXERCICES MULTI-VITESSES */}
          {stageTab === 'exercices' && (
            <div className="divide-y divide-[#2b253d] px-5">
              {activeSession.exercices.some((e) => e.stageRole) && (
                <div className="flex flex-wrap items-center gap-1.5 py-3">
                  <button
                    type="button"
                    onClick={() => setStageRoleFilter('all')}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      stageRoleFilter === 'all'
                        ? 'border-[#8a4fd1] bg-[#663399]/30 text-white'
                        : 'border-[#2b253d] bg-[#0d0b12] text-[#a39bb8] hover:text-white'
                    }`}
                  >
                    Toutes les étapes ({activeSession.exercices.length})
                  </button>
                  {(['base', 'build', 'section', 'full_groove', 'play_along'] as ExerciseStageRole[]).map(
                    (role) => {
                      const count = activeSession.exercices.filter((e) => e.stageRole === role).length;
                      if (count === 0) return null;
                      const meta = EXERCISE_STAGE_META[role];
                      return (
                        <button
                          key={role}
                          type="button"
                          onClick={() =>
                            setStageRoleFilter(stageRoleFilter === role ? 'all' : role)
                          }
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            stageRoleFilter === role
                              ? meta.badgeClass
                              : 'border-[#2b253d] bg-[#0d0b12] text-[#a39bb8] hover:text-white'
                          }`}
                        >
                          {meta.shortLabel}
                        </button>
                      );
                    }
                  )}
                </div>
              )}

              {activeSession.exercices.map((ex, idx) => {
                if (stageRoleFilter !== 'all' && ex.stageRole !== stageRoleFilter) {
                  return null;
                }
                const playableItem = playablePlaylist.find((p) => p.exerciseIndex === idx);
                const exDone = Boolean(sessionProg.declared.exercisesCompleted[ex.nom]);
                const ladder = resolveSpeedLadder(
                  ex.paliers,
                  ex.tempoDepart ?? activeSession.tempoDepart
                );
                const speedsDone = sessionProg.declared.exerciseSpeedsDone[ex.nom] ?? [];
                const roleMeta = ex.stageRole ? EXERCISE_STAGE_META[ex.stageRole] : null;
                const diffMeta = ex.difficultyLevel
                  ? DIFFICULTY_LEVEL_META[ex.difficultyLevel]
                  : null;

                return (
                  <div key={idx} className="py-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            onProgressChange((prev) =>
                              toggleExerciseCompleted(prev, activeSession.id, ex.nom)
                            );
                            if (!exDone) {
                              showGalluCelebration(
                                `+${XP_RULES.exercise} XP · Étape validée !`,
                                ex.isFullSongAction
                                  ? 'Bravo ! Tu viens de boucler le morceau entier — évalue ton résultat dans l’onglet 3.'
                                  : `Nickel ! Tu peux passer à l’étape suivante pour te rapprocher du morceau complet.`
                              );
                            }
                          }}
                          aria-label={
                            exDone ? `Décocher ${ex.nom}` : `Marquer ${ex.nom} comme fait`
                          }
                          aria-pressed={exDone}
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                            exDone
                              ? 'border-emerald-500 bg-emerald-600 text-white'
                              : 'border-[#4a3f66] bg-[#0d0b12] text-transparent hover:border-[#8a4fd1]'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 pb-1">
                            {roleMeta && (
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${roleMeta.badgeClass}`}
                              >
                                {roleMeta.shortLabel}
                              </span>
                            )}
                            {diffMeta && (
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${diffMeta.toneClass}`}
                              >
                                {diffMeta.label}
                              </span>
                            )}
                            {ex.barRange && (
                              <span className="font-['JetBrains_Mono'] text-[10px] text-[#c9a7eb]">
                                {ex.barRange}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-baseline gap-2">
                            <h3
                              className={`font-['Outfit'] text-base font-semibold ${
                                exDone ? 'text-[#b8b0cc] line-through' : 'text-white'
                              }`}
                            >
                              {ex.nom}
                            </h3>
                            <span className="text-[11px] text-[#a39bb8]">
                              {ex.isFullSongAction
                                ? '· chanson complète + vidéo'
                                : playableItem
                                ? '· lecteur interactif'
                                : '· pratique libre'}
                            </span>
                          </div>
                          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#c9c2d8]">
                            {ex.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {editMode && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleMoveExercise(activeWeek.semaine, activeSession.id, idx, -1)
                              }
                              title="Monter l'exercice"
                              className="rounded border border-[#2b253d] p-1.5 text-[#a39bb8] hover:border-[#8a4fd1] hover:text-white"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleMoveExercise(activeWeek.semaine, activeSession.id, idx, 1)
                              }
                              title="Descendre l'exercice"
                              className="rounded border border-[#2b253d] p-1.5 text-[#a39bb8] hover:border-[#8a4fd1] hover:text-white"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingExIdx(editingExIdx === idx ? null : idx)
                              }
                              title="Éditer l'exercice"
                              className="rounded border border-[#e3c28d]/50 p-1.5 text-[#e3c28d] hover:bg-[#e3c28d]/15"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteExercise(activeWeek.semaine, activeSession.id, idx)
                              }
                              title="Supprimer l'exercice"
                              className="rounded border border-red-500/40 p-1.5 text-red-300 hover:bg-red-500/15"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        {ex.isFullSongAction && ex.sourceSongId ? (
                          <button
                            type="button"
                            disabled={openingHarSongId !== null}
                            onClick={() => onOpenCourseHarSong(ex.sourceSongId!)}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#e3c28d] px-3.5 py-2 text-xs font-bold text-[#141022] transition-colors hover:bg-[#f0d3a4] disabled:opacity-60 whitespace-nowrap"
                          >
                            {openingHarSongId === ex.sourceSongId ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                            Ouvrir le morceau + Vidéo
                          </button>
                        ) : (
                          playableItem && (
                            <button
                              type="button"
                              onClick={() =>
                                onSelectExercise(playableItem.ctx, playablePlaylist)
                              }
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#663399] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7b42b5] whitespace-nowrap"
                            >
                              <Play className="h-3.5 w-3.5" />
                              Ouvrir l’exercice
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {ex.tip && (
                      <p className="mt-2 ml-8 rounded-md border border-[#2b253d] bg-[#1b1628]/80 px-3 py-1.5 text-[11px] text-[#e8dcf7]">
                        <span className="font-semibold text-[#e3c28d]">Astuce : </span>
                        {ex.tip}
                      </p>
                    )}

                    {editMode && editingExIdx === idx && (
                      <div className="mt-3 ml-8 space-y-2.5 rounded-xl border border-[#3a3154] bg-[#120f1b] p-4 text-xs">
                        <div className="grid gap-2.5 md:grid-cols-2">
                          <label className="block">
                            <span className="text-[11px] text-[#a39bb8]">Nom de l’exercice</span>
                            <input
                              type="text"
                              value={ex.nom}
                              onChange={(e) =>
                                handleUpdateExercise(activeWeek.semaine, activeSession.id, idx, {
                                  nom: e.target.value,
                                })
                              }
                              className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] text-[#a39bb8]">
                              Paliers BPM (séparés par des virgules)
                            </span>
                            <input
                              type="text"
                              value={ex.paliers.join(', ')}
                              onChange={(e) => {
                                const nums = e.target.value
                                  .split(/[,\s]+/)
                                  .map((v) => Math.round(Number(v)))
                                  .filter((n) => Number.isFinite(n) && n >= 30 && n <= 260);
                                if (nums.length > 0) {
                                  handleUpdateExercise(activeWeek.semaine, activeSession.id, idx, {
                                    paliers: [...new Set(nums)].sort((a, b) => a - b),
                                    tempoDepart: nums[0],
                                  });
                                }
                              }}
                              className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 font-['JetBrains_Mono'] text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                            />
                          </label>
                        </div>
                        <label className="block">
                          <span className="text-[11px] text-[#a39bb8]">Consigne / description</span>
                          <textarea
                            rows={2}
                            value={ex.description}
                            onChange={(e) =>
                              handleUpdateExercise(activeWeek.semaine, activeSession.id, idx, {
                                description: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                          />
                        </label>
                        <div className="grid gap-2.5 md:grid-cols-2">
                          <label className="block">
                            <span className="text-[11px] text-[#a39bb8]">Répétitions</span>
                            <input
                              type="text"
                              value={ex.repetitions}
                              onChange={(e) =>
                                handleUpdateExercise(activeWeek.semaine, activeSession.id, idx, {
                                  repetitions: e.target.value,
                                })
                              }
                              className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] text-[#a39bb8]">Critère de réussite</span>
                            <input
                              type="text"
                              value={ex.critereReussite}
                              onChange={(e) =>
                                handleUpdateExercise(activeWeek.semaine, activeSession.id, idx, {
                                  critereReussite: e.target.value,
                                })
                              }
                              className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                            />
                          </label>
                        </div>
                        <label className="block">
                          <span className="text-[11px] text-[#a39bb8]">Astuce rapide (optionnelle)</span>
                          <input
                            type="text"
                            value={ex.tip ?? ''}
                            onChange={(e) =>
                              handleUpdateExercise(activeWeek.semaine, activeSession.id, idx, {
                                tip: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                          />
                        </label>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setEditingExIdx(null)}
                            className="rounded-lg bg-[#663399] px-3 py-1 text-xs font-semibold text-white hover:bg-[#7b42b5]"
                          >
                            OK
                          </button>
                        </div>
                      </div>
                    )}

                    {shouldDisplayTextReference(ex.tabKind, ex.tablature, Boolean(playableItem)) && (
                      <pre className="mt-3 ml-8 overflow-x-auto rounded-lg bg-[#0d0b12] p-3 font-['JetBrains_Mono'] text-xs leading-relaxed text-[#e8dcf7]">
                        {ex.tablature}
                      </pre>
                    )}

                    {/* Direct speed ladder: click BPM to apply rhythm immediately, checkbox to validate */}
                    <div className="mt-3 ml-8 flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-[#8f86a8]">
                        Paliers BPM ({speedsDone.length}/{ladder.length}) :
                      </span>
                      {ladder.map((bpm) => {
                        const validated = speedsDone.includes(bpm);
                        const isCurrentBpm = Math.round(activeBpm) === bpm;
                        return (
                          <div
                            key={bpm}
                            className={`inline-flex items-center rounded-md border transition-colors ${
                              isCurrentBpm && !playableItem
                                ? 'border-[#8a4fd1] bg-[#663399]/30'
                                : validated
                                ? 'border-emerald-500/50 bg-emerald-500/15'
                                : 'border-[#2b253d] bg-[#0d0b12] hover:border-[#8a4fd1]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onChangeBpm(bpm);
                                if (playableItem) {
                                  onSelectExercise(playableItem.ctx, playablePlaylist, bpm);
                                }
                              }}
                              className="px-2 py-0.5 font-['JetBrains_Mono'] text-[11px] font-medium text-white tabular-nums"
                              title={
                                playableItem
                                  ? `Ouvrir l’exercice directement à ${bpm} BPM`
                                  : `Régler le rythme à ${bpm} BPM`
                              }
                            >
                              {bpm}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onProgressChange((prev) =>
                                  toggleExerciseSpeedDone(prev, activeSession.id, ex.nom, bpm)
                                );
                                if (!validated) {
                                  showGalluCelebration(
                                    `+${XP_RULES.speedTier} XP · Palier ${bpm} BPM`,
                                    'Bien joué ! Un palier propre de plus au compteur.'
                                  );
                                }
                              }}
                              aria-pressed={validated}
                              aria-label={
                                validated
                                  ? `Retirer la validation ${bpm} BPM`
                                  : `Valider le palier ${bpm} BPM`
                              }
                              title={
                                validated
                                  ? `Palier ${bpm} BPM validé (cliquer pour décocher)`
                                  : `Marquer ${bpm} BPM comme maîtrisé`
                              }
                              className={`mr-1 flex h-3.5 w-3.5 items-center justify-center rounded border transition-colors ${
                                validated
                                  ? 'border-emerald-400 bg-emerald-500 text-white'
                                  : 'border-[#4a3f66] text-transparent hover:border-[#8a4fd1]'
                              }`}
                            >
                              <Check className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-2 ml-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#a39bb8]">
                      {ex.repetitions && (
                        <span>
                          Répétitions : <span className="text-white">{ex.repetitions}</span>
                        </span>
                      )}
                      {ex.critereReussite && (
                        <>
                          {ex.repetitions && <span aria-hidden="true">·</span>}
                          <span>
                            Objectif :{' '}
                            <span className="text-emerald-300">{ex.critereReussite}</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center justify-between gap-2 py-4">
                {editMode ? (
                  <button
                    type="button"
                    onClick={() => handleAddExercise(activeWeek.semaine, activeSession.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#3a3154] bg-[#0d0b12]/60 px-3.5 py-2 text-xs font-medium text-[#c9a7eb] hover:border-[#8a4fd1] hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Ajouter un exercice
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => setStageTab('bilan')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5]"
                >
                  Passer au bilan & auto-évaluation
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STAGE 3: BILAN & ÉVALUATION */}
          {stageTab === 'bilan' && (() => {
            const exRatio =
              activeSession.exercices.length > 0
                ? exercisesDoneCount / activeSession.exercices.length
                : 0;
            const critRatio =
              activeSession.criteresReussite.length > 0
                ? criteriaDoneCount / activeSession.criteresReussite.length
                : 0;
            const confRatio = sessionProg.declared.confidence
              ? sessionProg.declared.confidence / 5
              : 0;
            const masteryScore = Math.round((exRatio * 0.45 + critRatio * 0.35 + confRatio * 0.2) * 100);
            const verdict =
              masteryScore >= 85
                ? {
                    label: 'Prêt pour la scène !',
                    tone: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200',
                    msg: 'Tu tiens le morceau du début à la fin avec régularité. Passe au défi suivant ou enregistre une prise pour fêter ça !',
                  }
                : masteryScore >= 55
                ? {
                    label: 'Solide — presque en place',
                    tone: 'border-[#e3c28d]/50 bg-[#e3c28d]/10 text-[#f3dec0]',
                    msg: 'Les fondations sont solides. Rejoue les mesures spécifiques (étape 3) et tente une prise complète avec la vidéo.',
                  }
                : masteryScore >= 20
                ? {
                    label: 'En rodage',
                    tone: 'border-sky-500/40 bg-sky-500/10 text-sky-200',
                    msg: 'Bon démarrage ! Consolide un palier BPM de plus sur l’étape 2 avant de viser la chanson complète.',
                  }
                : {
                    label: 'À découvrir',
                    tone: 'border-[#2b253d] bg-[#120f1b] text-[#c9c2d8]',
                    msg: 'Commence par cocher les exercices validés et les critères que tu maîtrises pour calculer ton score.',
                  };

            return (
            <div className="space-y-6 p-5 text-xs text-[#d6cfe6]">
              {/* Live Song Evaluation Verdict */}
              <div className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${verdict.tone}`}>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
                    Évaluation de la leçon
                    {activeWeek.targetSongTitle ? ` · ${activeWeek.targetSongTitle}` : ''}
                  </div>
                  <div className="mt-0.5 font-['Outfit'] text-lg font-bold text-white">
                    {verdict.label}
                  </div>
                  <p className="mt-1 text-xs opacity-90">{verdict.msg}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <div className="text-right">
                    <div className="font-['JetBrains_Mono'] text-2xl font-bold text-white tabular-nums">
                      {masteryScore}%
                    </div>
                    <div className="text-[10px] opacity-80">Maîtrise</div>
                  </div>
                  {activeWeek.targetSongId && (
                    <button
                      type="button"
                      disabled={openingHarSongId !== null}
                      onClick={() => onOpenCourseHarSong(activeWeek.targetSongId!)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#e3c28d] px-3 py-2 text-xs font-bold text-[#141022] hover:bg-[#f0d3a4] disabled:opacity-60 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Test vidéo
                    </button>
                  )}
                </div>
              </div>

              {/* Real Session Rollup */}
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#2b253d] bg-[#0d0b12]/70 p-4 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] text-[#8f86a8]">Étapes validées</div>
                  <div className="mt-1 font-['JetBrains_Mono'] text-xl font-bold text-white tabular-nums">
                    {exercisesDoneCount} / {activeSession.exercices.length}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#8f86a8]">Critères cochés</div>
                  <div className="mt-1 font-['JetBrains_Mono'] text-xl font-bold text-white tabular-nums">
                    {criteriaDoneCount} / {activeSession.criteresReussite.length}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#8f86a8]">Temps mesuré</div>
                  <div className="mt-1 font-['JetBrains_Mono'] text-xl font-bold text-white tabular-nums">
                    {formatDurationSeconds(
                      timerRunning ? elapsedSeconds : sessionProg.measured.practiceSeconds
                    )}
                  </div>
                </div>
              </div>

              {/* Checkable Evaluation Criteria */}
              {activeSession.criteresReussite.length > 0 && (
                <div>
                  <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                    Critères de réussite (coche ce que tu maîtrises)
                  </h3>
                  <ul className="mt-2 space-y-2">
                    {activeSession.criteresReussite.map((c, i) => {
                      const checked = Boolean(sessionProg.declared.criteriaChecked[c]);
                      return (
                        <li key={i}>
                          <button
                            type="button"
                            onClick={() =>
                              onProgressChange((prev) =>
                                toggleCriterionChecked(prev, activeSession.id, c)
                              )
                            }
                            aria-pressed={checked}
                            className="flex w-full items-start gap-2.5 rounded-lg border border-[#2b253d] bg-[#0d0b12]/60 px-3 py-2 text-left transition-colors hover:border-[#8a4fd1]"
                          >
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                checked
                                  ? 'border-emerald-400 bg-emerald-600 text-white'
                                  : 'border-[#4a3f66] text-transparent'
                              }`}
                            >
                              <Check className="h-3 w-3" />
                            </span>
                            <span className={checked ? 'text-emerald-200' : 'text-[#d6cfe6]'}>
                              {c}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div>
                <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                  Application musicale
                </h3>
                <p className="mt-1.5 leading-relaxed text-[#c9c2d8]">
                  {activeSession.application}
                </p>
              </div>

              {activeSession.ressource && resMeta && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2b253d] pt-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">
                        {activeSession.ressource.titre}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                          resMeta.tone === 'verified'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {resMeta.tone === 'verified' ? (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        {resMeta.short}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#a39bb8]">
                      {activeSession.ressource.auteur} ·{' '}
                      {activeSession.ressource.verificationNote}
                    </p>
                  </div>
                  <a
                    href={activeSession.ressource.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3 py-1.5 text-xs font-medium text-[#c9a7eb] hover:border-[#663399]"
                  >
                    Ouvrir la source
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

              <div className="grid gap-4 border-t border-[#2b253d] pt-4 md:grid-cols-[190px_170px_1fr]">
                <div>
                  <span className="block text-[11px] font-medium text-[#c9c2d8]">
                    Confiance (1 à 5)
                  </span>
                  <div className="mt-1.5 flex gap-1.5">
                    {([1, 2, 3, 4, 5] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() =>
                          onProgressChange((prev) =>
                            updateSessionDeclared(prev, activeSession.id, {
                              confidence:
                                sessionProg.declared.confidence === lvl ? null : lvl,
                            })
                          )
                        }
                        className={`h-8 w-8 rounded-md border font-['JetBrains_Mono'] text-xs font-semibold ${
                          sessionProg.declared.confidence === lvl
                            ? 'border-[#c9a7eb] bg-[#663399] text-white'
                            : 'border-[#2b253d] bg-[#0d0b12] text-[#a39bb8] hover:text-white'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="parcours-clean-bpm"
                    className="block text-[11px] font-medium text-[#c9c2d8]"
                  >
                    BPM propre atteint
                  </label>
                  <input
                    id="parcours-clean-bpm"
                    type="number"
                    min={30}
                    max={260}
                    placeholder={
                      activeSession.tempoDepart ? `${activeSession.tempoDepart}` : 'ex. 75'
                    }
                    value={sessionProg.declared.cleanBpm ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      const num = val === '' ? null : Number(val);
                      onProgressChange((prev) =>
                        updateSessionDeclared(prev, activeSession.id, {
                          cleanBpm:
                            num !== null && Number.isFinite(num)
                              ? Math.round(num)
                              : null,
                        })
                      );
                    }}
                    className="mt-1.5 h-8 w-full rounded-md border border-[#2b253d] bg-[#0d0b12] px-2.5 font-['JetBrains_Mono'] text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="parcours-notes"
                    className="block text-[11px] font-medium text-[#c9c2d8]"
                  >
                    Notes personnelles
                  </label>
                  <input
                    id="parcours-notes"
                    type="text"
                    placeholder="Points réussis, point à revoir…"
                    value={sessionProg.declared.notes}
                    onChange={(e) =>
                      onProgressChange((prev) =>
                        updateSessionDeclared(prev, activeSession.id, {
                          notes: e.target.value,
                        })
                      )
                    }
                    className="mt-1.5 h-8 w-full rounded-md border border-[#2b253d] bg-[#0d0b12] px-2.5 text-xs text-white placeholder:text-[#786f8f] focus:border-[#8a4fd1] focus:outline-none"
                  />
                </div>
              </div>
            </div>
            );
          })()}
        </article>
      </div>

      {/* Subtle Floating Gallu Celebration Toast */}
      {galluToast && (
        <div
          className="fixed bottom-5 right-5 z-40 flex max-w-sm items-center gap-3 rounded-xl border border-[#8a4fd1]/60 bg-[#181424]/95 p-3.5 shadow-2xl backdrop-blur-sm"
          role="status"
          aria-live="polite"
        >
          <GalluAvatar size="sm" pose="coach" />
          <div className="min-w-0 flex-1">
            <div className="font-['Outfit'] text-xs font-bold text-[#f3dec0]">
              {galluToast.title}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-[#d6cfe6]">
              {galluToast.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setGalluToast(null)}
            className="text-[10px] text-[#8f86a8] hover:text-white"
            aria-label="Fermer"
          >
            OK
          </button>
        </div>
      )}
    </div>
  );
}
