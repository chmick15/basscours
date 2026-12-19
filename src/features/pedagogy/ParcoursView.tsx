import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Music2,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveCourseExerciseContext,
  asciiTabToAlphaTex,
  COURSE_HAR_SONGS,
  CourseDataset,
  CourseSession,
  CourseWeek,
  formatDurationSeconds,
  formatRepartitionKey,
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
  1: 'Mois 1 — Fondations',
  2: 'Mois 2 — Rythme & manche',
  3: 'Mois 3 — Groove & slap',
  4: 'Mois 4 — Harmonie & oreille',
  5: 'Mois 5 — Styles & impro',
  6: 'Mois 6 — Autonomie & bilan',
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
  const [expandedMonths, setExpandedMonths] = useState<Record<number, boolean>>({
    1: true,
    2: false,
    3: false,
    4: false,
    5: false,
    6: false,
  });
  const [showMetaDrawer, setShowMetaDrawer] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const lastHandledResumeNonceRef = useRef<number>(0);

  useEffect(() => {
    if (isActive && !hasActivated) {
      setHasActivated(true);
    }
  }, [isActive, hasActivated]);

  // Load verified course JSON on first Parcours activation
  useEffect(() => {
    if (!hasActivated) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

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
      const list = grouped.get(w.mois) ?? [];
      list.push(w);
      grouped.set(w.mois, list);
    }
    return grouped;
  }, [dataset]);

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
        ex.tabKind === 'ascii_tab'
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

  if (loadError || !dataset || !activeWeek || !activeSession || !summary) {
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
                      onClick={() =>
                        onProgressChange((prev) =>
                          toggleExerciseSpeedDone(
                            prev,
                            activeSession.id,
                            activeExercise.exerciseName,
                            bpm
                          )
                        )
                      }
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

          <button
            type="button"
            onClick={() =>
              onProgressChange((prev) =>
                toggleExerciseCompleted(prev, activeSession.id, activeExercise.exerciseName)
              )
            }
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
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                Traçabilité & contenu
              </h3>
              <p className="text-[#a39bb8]">
                Les 118 exercices jouables sont convertis directement en tablature interactive alphaTab (les blocs ASCII redondants ou mentions génériques comme « libre » ont été retirés). Les 10 morceaux complets du pack HAR (dont Hysteria et Virtual Insanity) sont reliés directement aux semaines correspondantes.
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
          <div className="space-y-1">
            {Array.from(weeksByMonth.entries())
              .sort(([a], [b]) => a - b)
              .map(([month, weeks]) => {
                const isOpen = expandedMonths[month] ?? false;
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
                          return (
                            <button
                              key={week.semaine}
                              type="button"
                              onClick={() => handleSelectWeek(week)}
                              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors ${
                                isSelected
                                  ? 'bg-[#663399]/30 text-white'
                                  : 'text-[#c9c2d8] hover:bg-[#1e1a2b]'
                              }`}
                            >
                              <div className="min-w-0 pr-2">
                                <div className="font-['JetBrains_Mono'] text-[10px] text-[#c9a7eb] tabular-nums">
                                  S{String(week.semaine).padStart(2, '0')}
                                </div>
                                <div className="truncate text-xs">{week.titre}</div>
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
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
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
                  <button
                    key={sess.id}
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
                );
              })}
            </div>
            <span className="text-xs text-[#8f86a8]">
              Semaine {String(activeWeek.semaine).padStart(2, '0')} · {activeWeek.titre}
            </span>
          </div>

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
                onClick={() =>
                  onProgressChange((prev) =>
                    updateSessionDeclared(prev, activeSession.id, {
                      completed: !sessionProg.declared.completed,
                    })
                  )
                }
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
            </div>
          </div>

          {activeSession.rappelSecurite && (
            <div className="flex items-start gap-2.5 border-b border-[#2b253d] bg-amber-500/10 px-5 py-2.5 text-xs text-amber-100">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                <span className="font-semibold text-amber-200">Ergonomie : </span>
                {activeSession.rappelSecurite}
              </span>
            </div>
          )}

          {/* Clear 3-Stage Session Flow Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] bg-[#120f1b]/60 px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'cours' as SessionStageTab, label: '1. Cours' },
                {
                  id: 'exercices' as SessionStageTab,
                  label: `2. Exercices (${exercisesDoneCount}/${activeSession.exercices.length})`,
                },
                {
                  id: 'bilan' as SessionStageTab,
                  label: `3. Bilan & Évaluation (${criteriaDoneCount}/${activeSession.criteresReussite.length})`,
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

          {/* STAGE 1: COURS */}
          {stageTab === 'cours' && (
            <div className="space-y-6 p-5 text-xs text-[#d6cfe6]">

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
              {activeSession.exercices.map((ex, idx) => {
                const playableItem = playablePlaylist.find((p) => p.exerciseIndex === idx);
                const exDone = Boolean(sessionProg.declared.exercisesCompleted[ex.nom]);
                const ladder = resolveSpeedLadder(
                  ex.paliers,
                  ex.tempoDepart ?? activeSession.tempoDepart
                );
                const speedsDone = sessionProg.declared.exerciseSpeedsDone[ex.nom] ?? [];

                return (
                  <div key={idx} className="py-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            onProgressChange((prev) =>
                              toggleExerciseCompleted(prev, activeSession.id, ex.nom)
                            )
                          }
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
                          <div className="flex flex-wrap items-baseline gap-2">
                            <h3
                              className={`font-['Outfit'] text-base font-semibold ${
                                exDone ? 'text-[#b8b0cc] line-through' : 'text-white'
                              }`}
                            >
                              {ex.nom}
                            </h3>
                            <span className="text-[11px] text-[#a39bb8]">
                              {playableItem ? '· lecteur interactif' : '· pratique libre'}
                            </span>
                          </div>
                          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#c9c2d8]">
                            {ex.description}
                          </p>
                        </div>
                      </div>

                      {playableItem && (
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
                      )}
                    </div>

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
                              onClick={() =>
                                onProgressChange((prev) =>
                                  toggleExerciseSpeedDone(prev, activeSession.id, ex.nom, bpm)
                                )
                              }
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

              <div className="flex justify-end py-4">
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
          {stageTab === 'bilan' && (
            <div className="space-y-6 p-5 text-xs text-[#d6cfe6]">
              {/* Real Session Rollup */}
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#2b253d] bg-[#0d0b12]/70 p-4 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] text-[#8f86a8]">Exercices cochés</div>
                  <div className="mt-1 font-['JetBrains_Mono'] text-xl font-bold text-white tabular-nums">
                    {exercisesDoneCount} / {activeSession.exercices.length}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#8f86a8]">Critères validés</div>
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
          )}
        </article>
      </div>
    </div>
  );
}
