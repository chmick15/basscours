import * as alphaTab from '@coderline/alphatab';
import {
  ChevronDown,
  FileDown,
  FolderPlus,
  Loader2,
  Mic,
  Music2,
  Pause,
  Play,
  Radio,
  Repeat,
  SlidersHorizontal,
  Square,
  Timer,
  Upload,
  Volume2,
  Youtube,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BassTunerStrip, LiveNoteMatchStatus } from './components/BassTunerStrip';
import { GalluAvatar, galluMascot, GalluTip, GalluTourModal } from './components/GalluGuide';
import { HomeView } from './components/HomeView';
import { BatchImportReport, LibraryBrowserView } from './components/LibraryBrowserView';
import {
  ActiveBeatSnapshot,
  PracticeKaraokeHud,
  SpeedTrainerConfig,
} from './components/PracticeKaraokeHud';
import { SaveToLibraryModal } from './components/SaveToLibraryModal';
import { SongsterrHarModal } from './components/SongsterrHarModal';
import { TrackMixerPanel } from './components/TrackMixerPanel';
import { YouTubeSyncPanel } from './components/YouTubeSyncPanel';
import {
  ActiveCourseExerciseContext,
  COURSE_HAR_EXCLUDED_SONG_IDS,
  COURSE_HAR_PACK_PATHS,
  COURSE_HAR_SONGS,
  CourseHarPackKey,
} from './features/pedagogy/courseModel';
import {
  addMeasuredPracticeTime,
  CourseProgressState,
  loadCourseProgress,
  saveCourseProgress,
} from './features/pedagogy/courseProgressStore';
import { ParcoursView } from './features/pedagogy/ParcoursView';
import {
  installAudioMasteringHook,
  MasteringPreset,
  setMasteringPreset,
} from './lib/audioMastering';
import {
  CountInHandle,
  loadMetronomeConfig,
  MetronomeConfig,
  playMetronomeClick,
  preloadMetronomeAudio,
  saveMetronomeConfig,
  scheduleCountIn,
} from './lib/customMetronome';
import {
  buildPreviewMidiFile,
  findMasterBarForTick,
  isLoopWrapDetected,
  resolveMetronomeSlot,
} from './engines/alphatab/playerHelpers';
import {
  applyAdaptationsToScore,
  buildInitialAdaptations,
  getTracksForPracticeMode,
  InstrumentPracticeMode,
  TrackAdaptationConfig,
} from './lib/instrumentAdapter';
import {
  base64ToUint8,
  deleteLibraryFolder,
  deleteLibrarySong,
  deleteLibrarySongsBatch,
  findDuplicateSong,
  initializeAndLoadLibrary,
  LibraryFolder,
  LibrarySong,
  parseLibraryBackupJson,
  saveLibraryBatch,
  saveLibraryFolder,
  saveLibrarySong,
  SongContentFormat,
  SongSourceType,
  uint8ToBase64,
} from './lib/libraryStore';
import { exportScoreToPdf } from './lib/pdfExporter';
import { formatTuningLabel, parseSongsterrHar } from './lib/songsterrHarParser';
import {
  parseBarRange,
  sliceSongsterrJsonToBars,
  songsterrJsonToMusicXml,
  SongYoutubeVideo,
} from './lib/songsterrJson';

interface PendingSaveDraft {
  title: string;
  artist: string;
  tempoBpm: number;
  tuningLabel: string;
  measureCount: number;
  trackCount: number;
  hasBassTrack: boolean;
  source: SongSourceType;
  fileFormat: SongContentFormat;
  fileName: string;
  songsterrSongId?: number;
  payload: string;
  songsterrJsonPayload?: string;
}

const EMPTY_SNAPSHOT: ActiveBeatSnapshot = {
  beat: null,
  nextBeat: null,
  barIndex: 0,
  totalBars: 1,
  beatInBar: 0,
  beatsPerBar: 4,
  beatProgress: 0,
  currentMs: 0,
  endMs: 0,
  tempoBpm: 92,
};

export default function App() {
  const scoreHostRef = useRef<HTMLDivElement | null>(null);
  const alphaTabHostRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<alphaTab.AlphaTabApi | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scoreRef = useRef<alphaTab.model.Score | null>(null);
  const configsRef = useRef<Record<number, TrackAdaptationConfig>>({});
  const focusTrackIndexRef = useRef<number>(0);
  const visibleIndexesRef = useRef<number[]>([]);
  const librarySongsRef = useRef<LibrarySong[]>([]);
  const lastSavedSongIdRef = useRef<string | null>(null);

  const pendingScoreRenderRef = useRef<{
    score: alphaTab.model.Score;
    visible: number[];
  } | null>(null);
  const needsVisibleRerenderRef = useRef<boolean>(false);

  const [activeView, setActiveView] = useState<
    'home' | 'parcours' | 'library' | 'practice'
  >('home');
  const [tourOpen, setTourOpen] = useState(false);
  const [openingHarSongId, setOpeningHarSongId] = useState<number | null>(null);
  const [importingCoursePack, setImportingCoursePack] = useState(false);
  const courseHarCacheRef = useRef<
    Partial<Record<CourseHarPackKey, ReturnType<typeof parseSongsterrHar>>>
  >({});
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [librarySongs, setLibrarySongs] = useState<LibrarySong[]>([]);
  const [activeLibrarySongId, setActiveLibrarySongId] = useState<string | null>(null);
  const [pendingDraft, setPendingDraft] = useState<PendingSaveDraft | null>(null);

  const [scoreTitle, setScoreTitle] = useState<string>('Creep');
  const [scoreSubtitle, setScoreSubtitle] = useState<string>('Radiohead · Chargement…');
  const [tracks, setTracks] = useState<alphaTab.model.Track[]>([]);
  const [configs, setConfigs] = useState<Record<number, TrackAdaptationConfig>>({});
  const [visibleTrackIndexes, setVisibleTrackIndexes] = useState<number[]>([]);
  const [focusTrackIndex, setFocusTrackIndex] = useState<number>(0);

  const [showFretboard, setShowFretboard] = useState(true);
  const [showMixer, setShowMixer] = useState(false);
  const [showTuner, setShowTuner] = useState(false);
  const [showYoutube, setShowYoutube] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [youtubeVideos, setYoutubeVideos] = useState<SongYoutubeVideo[]>([]);
  const [selectedYoutubeVideoId, setSelectedYoutubeVideoId] = useState<string>('');
  const [youtubeOffsetSec, setYoutubeOffsetSec] = useState<number>(0);
  const [synthMutedForYoutube, setSynthMutedForYoutube] = useState(false);
  const [loadingSongLabel, setLoadingSongLabel] = useState<string | null>(null);
  const [liveMatchStatus, setLiveMatchStatus] = useState<LiveNoteMatchStatus>('idle');

  const [playerReady, setPlayerReady] = useState(false);
  const [soundFontReady, setSoundFontReady] = useState(false);
  const [soundFontProgress, setSoundFontProgress] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [baseTempoBpm, setBaseTempoBpm] = useState(92);
  const [targetBpm, setTargetBpm] = useState(92);
  const [speedTrainer, setSpeedTrainer] = useState<SpeedTrainerConfig>({
    enabled: false,
    startBpm: 65,
    goalBpm: 92,
    stepBpm: 5,
    loopsPerStep: 2,
    currentLoopPass: 0,
  });
  const [masteringPreset, setMasteringPresetState] = useState<MasteringPreset>('songsterr');
  const [masterVolume, setMasterVolume] = useState(0.9);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [metronomeConfig, setMetronomeConfig] = useState<MetronomeConfig>(() =>
    loadMetronomeConfig()
  );
  const [countInOn, setCountInOn] = useState(false);
  const [countingIn, setCountingIn] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [hasRange, setHasRange] = useState(false);
  const [snapshot, setSnapshot] = useState<ActiveBeatSnapshot>(EMPTY_SNAPSHOT);
  const [practiceMode, setPracticeMode] = useState<InstrumentPracticeMode>('bass');
  const [scoreZoom, setScoreZoom] = useState<number>(1);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [harModalOpen, setHarModalOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [batchReport, setBatchReport] = useState<BatchImportReport | null>(null);
  const importMenuRef = useRef<HTMLDivElement | null>(null);

  const [courseProgress, setCourseProgress] = useState<CourseProgressState>(() =>
    loadCourseProgress()
  );
  const [activeExercise, setActiveExercise] = useState<ActiveCourseExerciseContext | null>(
    null
  );
  const [resumeTriggerNonce, setResumeTriggerNonce] = useState(0);

  // Lifted live stopwatch so time stays visible & running inside the integrated Exercise player
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const timerStartMsRef = useRef<number | null>(null);
  const timerSessionIdRef = useRef<string>('S01-A1');

  useEffect(() => {
    saveCourseProgress(courseProgress);
  }, [courseProgress]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      if (timerStartMsRef.current !== null) {
        setElapsedSeconds(Math.floor((Date.now() - timerStartMsRef.current) / 1000));
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const handleToggleTimer = useCallback((sessionId: string) => {
    if (timerStartMsRef.current !== null) {
      const secs = Math.floor((Date.now() - timerStartMsRef.current) / 1000);
      const targetSid = timerSessionIdRef.current;
      timerStartMsRef.current = null;
      setTimerRunning(false);
      setElapsedSeconds(0);
      if (secs >= 1) {
        setCourseProgress((prev) => addMeasuredPracticeTime(prev, targetSid, secs));
      }
    } else {
      timerSessionIdRef.current = sessionId;
      timerStartMsRef.current = Date.now();
      setElapsedSeconds(0);
      setTimerRunning(true);
    }
  }, []);

  const handleResetTimer = useCallback(() => {
    timerStartMsRef.current = null;
    setTimerRunning(false);
    setElapsedSeconds(0);
  }, []);

  useEffect(() => {
    if (!importMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (importMenuRef.current && !importMenuRef.current.contains(e.target as Node)) {
        setImportMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setImportMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [importMenuOpen]);

  const handleCourseProgressChange = useCallback(
    (updater: (prev: CourseProgressState) => CourseProgressState) => {
      setCourseProgress((prev) => updater(prev));
    },
    []
  );

  const baseTempoBpmRef = useRef(baseTempoBpm);
  const targetBpmRef = useRef(targetBpm);
  const speedTrainerRef = useRef(speedTrainer);
  const practiceModeRef = useRef(practiceMode);
  const metronomeOnRef = useRef(metronomeOn);
  const metronomeConfigRef = useRef(metronomeConfig);
  const lastMetronomeSlotRef = useRef<string | null>(null);
  const countInHandleRef = useRef<CountInHandle | null>(null);
  const prevLoopTickRef = useRef<number | null>(null);
  const lastManualSeekAtRef = useRef<number>(0);
  const lastSnapshotCommitRef = useRef<{
    barIndex: number;
    beatInBar: number;
    beatsPerBar: number;
    totalBars: number;
    tempoBpm: number;
    msBucket: number;
    endMs: number;
  }>({
    barIndex: -1,
    beatInBar: -1,
    beatsPerBar: 4,
    totalBars: 1,
    tempoBpm: 92,
    msBucket: -1,
    endMs: -1,
  });
  const midiReloadTimerRef = useRef<number | null>(null);
  const pendingMidiRestoreRef = useRef<{
    wasPlaying: boolean;
    savedTick: number;
    savedRange: alphaTab.synth.PlaybackRange | null;
    savedLooping: boolean;
  } | null>(null);

  useEffect(() => {
    baseTempoBpmRef.current = baseTempoBpm;
  }, [baseTempoBpm]);

  useEffect(() => {
    targetBpmRef.current = targetBpm;
  }, [targetBpm]);

  useEffect(() => {
    speedTrainerRef.current = speedTrainer;
  }, [speedTrainer]);

  useEffect(() => {
    practiceModeRef.current = practiceMode;
  }, [practiceMode]);

  useEffect(() => {
    metronomeOnRef.current = metronomeOn;
    if (!metronomeOn) {
      lastMetronomeSlotRef.current = null;
    }
  }, [metronomeOn]);

  useEffect(() => {
    metronomeConfigRef.current = metronomeConfig;
  }, [metronomeConfig]);

  useEffect(() => {
    librarySongsRef.current = librarySongs;
  }, [librarySongs]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const extractYoutubeVideosFromSong = useCallback((song: LibrarySong): SongYoutubeVideo[] => {
    if (Array.isArray(song.youtubeVideos) && song.youtubeVideos.length > 0) {
      return song.youtubeVideos;
    }
    if (song.songsterrJsonPayload) {
      try {
        const parsed = JSON.parse(song.songsterrJsonPayload) as {
          song?: { videos?: SongYoutubeVideo[] };
        };
        if (Array.isArray(parsed?.song?.videos) && parsed.song.videos.length > 0) {
          return parsed.song.videos.filter(
            (v): v is SongYoutubeVideo => Boolean(v && typeof v.videoId === 'string')
          );
        }
      } catch {
        // Ignore malformed optional JSON
      }
    }
    return [];
  }, []);

  const loadAdaptedScore = useCallback(
    (rawScore: alphaTab.model.Score, sourceHint?: string): alphaTab.model.Score | null => {
      const api = apiRef.current;
      if (!api) return null;

      const initialConfigs = buildInitialAdaptations(rawScore);
      const selection = getTracksForPracticeMode(rawScore, initialConfigs, practiceModeRef.current);
      if (selection.resolvedMode === 'guitar') {
        for (const t of rawScore.tracks) {
          if (initialConfigs[t.index]?.role === 'guitar') {
            initialConfigs[t.index].displayMode = 'both';
          }
        }
      }
      applyAdaptationsToScore(rawScore, initialConfigs, api.settings);

      const { visible, focus, resolvedMode } = selection;

      scoreRef.current = rawScore;
      configsRef.current = initialConfigs;
      visibleIndexesRef.current = visible;
      focusTrackIndexRef.current = focus;
      practiceModeRef.current = resolvedMode;

      setConfigs(initialConfigs);
      setTracks([...rawScore.tracks]);
      setVisibleTrackIndexes(visible);
      setFocusTrackIndex(focus);
      setPracticeMode(resolvedMode);

      const title = rawScore.title?.trim() || sourceHint || 'Partition sans titre';
      const artist = rawScore.artist?.trim() || '';
      setScoreTitle(title);
      setScoreSubtitle(
        [artist, `${rawScore.tracks.length} piste(s)`, `${rawScore.masterBars.length} mesures`]
          .filter(Boolean)
          .join(' · ')
      );
      setError('');
      setIsPlaying(false);
      setHasRange(false);
      setIsLooping(false);

      const firstBeat =
        rawScore.tracks[focus]?.staves[0]?.bars[0]?.voices[0]?.beats.find((b) => !b.isRest) ??
        rawScore.tracks[focus]?.staves[0]?.bars[0]?.voices[0]?.beats[0] ??
        null;

      const songTempo = Math.max(30, Math.round(rawScore.tempo || 120));
      baseTempoBpmRef.current = songTempo;
      targetBpmRef.current = songTempo;
      setBaseTempoBpm(songTempo);
      setTargetBpm(songTempo);
      setSpeedTrainer((prev) => ({
        ...prev,
        enabled: false,
        startBpm: Math.max(35, Math.round(songTempo * 0.7)),
        goalBpm: songTempo,
        currentLoopPass: 0,
      }));
      prevLoopTickRef.current = null;
      lastMetronomeSlotRef.current = null;
      countInHandleRef.current?.cancel();
      countInHandleRef.current = null;
      setCountingIn(false);
      if (midiReloadTimerRef.current !== null) {
        window.clearTimeout(midiReloadTimerRef.current);
        midiReloadTimerRef.current = null;
      }
      pendingMidiRestoreRef.current = null;
      lastSnapshotCommitRef.current = {
        barIndex: -1,
        beatInBar: -1,
        beatsPerBar: rawScore.masterBars[0]?.timeSignatureNumerator || 4,
        totalBars: rawScore.masterBars.length,
        tempoBpm: songTempo,
        msBucket: -1,
        endMs: -1,
      };

      setSnapshot({
        beat: firstBeat,
        nextBeat: firstBeat?.nextBeat ?? null,
        barIndex: 0,
        totalBars: rawScore.masterBars.length,
        beatInBar: 0,
        beatsPerBar: rawScore.masterBars[0]?.timeSignatureNumerator || 4,
        beatProgress: 0,
        currentMs: 0,
        endMs: 0,
        tempoBpm: songTempo,
      });

      api.playbackSpeed = 1;
      api.playbackRange = null;
      api.isLooping = false;

      // Critical anti-blank-score guard: never call api.renderScore() into a hidden (0px) container!
      const hostWidth = scoreHostRef.current?.clientWidth ?? 0;
      if (hostWidth < 120) {
        pendingScoreRenderRef.current = { score: rawScore, visible };
        needsVisibleRerenderRef.current = true;
      } else {
        pendingScoreRenderRef.current = null;
        needsVisibleRerenderRef.current = false;
        api.renderScore(rawScore, visible);
      }
      return rawScore;
    },
    []
  );

  const handleOpenCourseExercise = useCallback(
    async (ctx: ActiveCourseExerciseContext, initialBpm?: number) => {
      const api = apiRef.current;
      if (!api) return;
      try {
        let parsedScore: alphaTab.model.Score | null = null;
        let isMultiTrack = false;

        // Upgrade steps 2–4 to a real multi-track band slice (Bass + Drums + Guitar + Keys + Vocals!)
        // so the learner can gradually turn instruments ON and recognize the real song.
        const range = parseBarRange(ctx.barRange);
        if (
          ctx.sourceSongId &&
          range &&
          ctx.stageRole &&
          ctx.stageRole !== 'base' &&
          ctx.stageRole !== 'play_along'
        ) {
          const meta = COURSE_HAR_SONGS[ctx.sourceSongId];
          if (meta?.pack) {
            try {
              setLoadingSongLabel(`${ctx.exerciseName}`);
              let packCands = courseHarCacheRef.current[meta.pack];
              if (!packCands) {
                const res = await fetch(`${import.meta.env.BASE_URL}${COURSE_HAR_PACK_PATHS[meta.pack]}`);
                if (res.ok) {
                  const text = await res.text();
                  packCands = parseSongsterrHar(
                    text,
                    meta.pack === 'pack1' ? 'musique_cours.har' : 'cours_full.har'
                  ).filter(
                    (c) => c.songId === undefined || !COURSE_HAR_EXCLUDED_SONG_IDS.has(c.songId)
                  );
                  courseHarCacheRef.current[meta.pack] = packCands;
                }
              }
              const cand = packCands?.find((c) => c.songId === ctx.sourceSongId);
              if (cand?.songJson) {
                const sliced = sliceSongsterrJsonToBars(
                  cand.songJson,
                  range.startBar,
                  range.endBar,
                  6
                );
                if (sliced) {
                  const xml = songsterrJsonToMusicXml(sliced);
                  const xmlBytes = new TextEncoder().encode(xml);
                  parsedScore = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
                    xmlBytes,
                    api.settings
                  );
                  isMultiTrack = (parsedScore?.tracks.length ?? 0) > 1;
                }
              }
            } catch {
              // Fall back seamlessly to verified alphaTex excerpt below
              parsedScore = null;
            } finally {
              setLoadingSongLabel(null);
            }
          }
        }

        if (!parsedScore) {
          const importer = new alphaTab.importer.AlphaTexImporter();
          importer.initFromString(ctx.alphaTex, api.settings);
          parsedScore = importer.readScore();
        }

        practiceModeRef.current = 'bass';
        const adapted = loadAdaptedScore(parsedScore, `${ctx.sessionId} — ${ctx.exerciseName}`);
        if (!adapted) return;

        // Auto-loop short exercise excerpts so the player can repeat smoothly
        setIsLooping(true);
        api.isLooping = true;

        // When multi-track slice is loaded, keep ALL tracks audible in the background (bass slightly forward)
        // or let the user mute/solo any track right from the mixer!
        if (isMultiTrack) {
          setNotice(
            `Extrait multi-pistes chargé (${adapted.tracks.length} instruments) · Boucle active · Cliquez sur « Instruments » pour doser batterie, guitare et chant.`
          );
        } else {
          setNotice('Boucle active sur cet extrait · Utilisez les paliers BPM pour progresser en douceur.');
        }

        const chosenBpm = initialBpm ?? ctx.activeBpm;
        if (typeof chosenBpm === 'number' && Number.isFinite(chosenBpm)) {
          const clamped = Math.max(30, Math.min(240, Math.round(chosenBpm)));
          targetBpmRef.current = clamped;
          setTargetBpm(clamped);
          api.playbackSpeed = clamped / Math.max(1, baseTempoBpmRef.current);
        }

        // Auto-enable 1-bar countdown for every lesson exercise so the player starts ready
        setCountInOn(true);
        preloadMetronomeAudio();
        api.countInVolume = 0;

        setActiveLibrarySongId(null);
        setPendingDraft(null);
        setActiveExercise(ctx);
        // Stay right inside Parcours! Integrated 2-column exercise player opens in place.
        setActiveView('parcours');
        setError('');
        // Queue a guaranteed visible render once the flex/grid container widens > 0px
        needsVisibleRerenderRef.current = true;
        if (!pendingScoreRenderRef.current) {
          pendingScoreRenderRef.current = {
            score: adapted,
            visible: visibleIndexesRef.current,
          };
        }
      } catch (err) {
        setLoadingSongLabel(null);
        setError(
          err instanceof Error
            ? `Impossible de charger cet exercice : ${err.message}`
            : 'Impossible de charger cet exercice.'
        );
      }
    },
    [loadAdaptedScore]
  );

  const handleExitCourseExercise = useCallback(() => {
    cancelActiveCountIn();
    lastMetronomeSlotRef.current = null;
    apiRef.current?.stop();
    setIsPlaying(false);
    setActiveExercise(null);
  }, [cancelActiveCountIn]);

  const loadScoreFromBytes = useCallback(
    async (
      fileName: string,
      bytes: Uint8Array,
      sourceHint?: string,
      options?: {
        source?: SongSourceType;
        librarySongId?: string | null;
        songsterrSongId?: number;
        fileFormat?: SongContentFormat;
      }
    ) => {
      const api = apiRef.current;
      if (!api) return;
      setError('');
      setNotice('');

      try {
        const lower = fileName.toLowerCase();
        const explicitFmt = options?.fileFormat;
        let parsedScore: alphaTab.model.Score;
        let fileFormat: SongContentFormat = explicitFmt ?? 'binary-base64';
        let payload = '';
        let songsterrJsonPayload: string | undefined;
        let detectedSongsterrId = options?.songsterrSongId;

        if (explicitFmt === 'musicxml') {
          parsedScore = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, api.settings);
          fileFormat = 'musicxml';
          payload = new TextDecoder().decode(bytes);
        } else if (explicitFmt === 'alphatex') {
          const tex = new TextDecoder().decode(bytes);
          const importer = new alphaTab.importer.AlphaTexImporter();
          importer.initFromString(tex, api.settings);
          parsedScore = importer.readScore();
          fileFormat = 'alphatex';
          payload = tex;
        } else if (explicitFmt === 'binary-base64') {
          parsedScore = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, api.settings);
          fileFormat = 'binary-base64';
          payload = uint8ToBase64(bytes);
        } else if (lower.endsWith('.har') || lower.endsWith('.txt')) {
          const rawText = new TextDecoder().decode(bytes);
          const candidates = parseSongsterrHar(rawText, fileName);
          const first = candidates[0];
          const xmlBytes = new TextEncoder().encode(first.musicXml);
          parsedScore = alphaTab.importer.ScoreLoader.loadScoreFromBytes(xmlBytes, api.settings);
          fileFormat = 'musicxml';
          payload = first.musicXml;
          songsterrJsonPayload = JSON.stringify(first.songJson, null, 2);
          detectedSongsterrId = first.songId;
        } else if (lower.endsWith('.json')) {
          const rawText = new TextDecoder().decode(bytes);
          const raw = JSON.parse(rawText);
          if (raw?.log?.entries) {
            const candidates = parseSongsterrHar(rawText, fileName);
            const first = candidates[0];
            const xmlBytes = new TextEncoder().encode(first.musicXml);
            parsedScore = alphaTab.importer.ScoreLoader.loadScoreFromBytes(xmlBytes, api.settings);
            fileFormat = 'musicxml';
            payload = first.musicXml;
            songsterrJsonPayload = JSON.stringify(first.songJson, null, 2);
            detectedSongsterrId = first.songId;
          } else {
            const xml = songsterrJsonToMusicXml(raw);
            const xmlBytes = new TextEncoder().encode(xml);
            parsedScore = alphaTab.importer.ScoreLoader.loadScoreFromBytes(xmlBytes, api.settings);
            fileFormat = 'musicxml';
            payload = xml;
            songsterrJsonPayload = rawText;
            if (typeof raw?.songId === 'number') {
              detectedSongsterrId = raw.songId;
            }
          }
        } else if (lower.endsWith('.atx')) {
          const tex = new TextDecoder().decode(bytes);
          const importer = new alphaTab.importer.AlphaTexImporter();
          importer.initFromString(tex, api.settings);
          parsedScore = importer.readScore();
          fileFormat = 'alphatex';
          payload = tex;
        } else if (lower.endsWith('.musicxml') || lower.endsWith('.xml')) {
          parsedScore = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, api.settings);
          fileFormat = 'musicxml';
          payload = new TextDecoder().decode(bytes);
        } else {
          parsedScore = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, api.settings);
          fileFormat = 'binary-base64';
          payload = uint8ToBase64(bytes);
        }

        const adapted = loadAdaptedScore(parsedScore, sourceHint ?? fileName);
        if (!adapted) return;
        setActiveExercise(null);

        if (options?.librarySongId) {
          setActiveLibrarySongId(options.librarySongId);
          setPendingDraft(null);
          return;
        }

        const resolvedTitle =
          adapted.title?.trim() || sourceHint || fileName.replace(/\.[^.]+$/, '');
        const resolvedArtist = adapted.artist?.trim() || 'Artiste inconnu';

        const duplicate = findDuplicateSong(librarySongsRef.current, {
          title: resolvedTitle,
          artist: resolvedArtist,
          songsterrSongId: detectedSongsterrId,
          payload,
        });

        if (duplicate) {
          setActiveLibrarySongId(duplicate.id);
          setPendingDraft(null);
          setNotice(
            `« ${duplicate.title} — ${duplicate.artist} » est déjà enregistré dans votre bibliothèque. Aucun doublon créé.`
          );
          return;
        }

        setActiveLibrarySongId(null);
        const cfgs = configsRef.current;
        const bassTrack = adapted.tracks.find((t) => cfgs[t.index]?.role === 'bass');
        setPendingDraft({
          title: resolvedTitle,
          artist: resolvedArtist,
          tempoBpm: adapted.tempo || 120,
          tuningLabel: formatTuningLabel(bassTrack?.staves[0]?.tuning),
          measureCount: adapted.masterBars.length,
          trackCount: adapted.tracks.length,
          hasBassTrack: Boolean(bassTrack),
          source: options?.source ?? 'local',
          fileFormat,
          fileName,
          songsterrSongId: detectedSongsterrId,
          payload,
          songsterrJsonPayload,
        });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [loadAdaptedScore]
  );

  const playLibrarySong = useCallback(
    async (song: LibrarySong) => {
      const api = apiRef.current;
      if (!api) return;
      setError('');
      setNotice('');
      cancelActiveCountIn();
      try {
        api.stop();
      } catch {
        // Ignore if nothing playing
      }
      setIsPlaying(false);
      // Immediately reflect selected song & switch view so the previous song (e.g. Creep) never flashes!
      setActiveLibrarySongId(song.id);
      setScoreTitle(song.title);
      setScoreSubtitle(`${song.artist} · Chargement de la partition…`);
      setLoadingSongLabel(`${song.title} — ${song.artist}`);
      setActiveExercise(null);
      setPendingDraft(null);

      // Load YouTube videos immediately from song metadata or Songsterr JSON payload
      const videos = extractYoutubeVideosFromSong(song);
      setYoutubeVideos(videos);
      const initialVideoId = song.selectedYoutubeVideoId && videos.some((v) => v.videoId === song.selectedYoutubeVideoId)
        ? song.selectedYoutubeVideoId
        : videos[0]?.videoId ?? '';
      setSelectedYoutubeVideoId(initialVideoId);
      setYoutubeOffsetSec(0);
      setSynthMutedForYoutube(false);
      if (apiRef.current) {
        apiRef.current.masterVolume = masterVolume;
      }
      if (videos.length > 0 && isOnline) {
        setShowYoutube(true);
      }

      setActiveView('practice');

      try {
        let bytes: Uint8Array;
        let fileName = song.fileName;
        if (song.fileFormat === 'binary-base64') {
          bytes = base64ToUint8(song.payload);
        } else {
          bytes = new TextEncoder().encode(song.payload);
          if (song.fileFormat === 'alphatex' && !fileName.endsWith('.atx')) {
            fileName = `${song.fileName}.atx`;
          }
        }
        // Wait 1 frame so practice container is visible (>120px) and alphaTab renders directly into it
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
        await loadScoreFromBytes(fileName, bytes, song.title, {
          source: song.source,
          librarySongId: song.id,
          songsterrSongId: song.songsterrSongId,
          fileFormat: song.fileFormat,
        });

        const updated: LibrarySong = { ...song, lastPlayedAt: Date.now() };
        await saveLibrarySong(updated);
        setLibrarySongs((prev) => prev.map((item) => (item.id === song.id ? updated : item)));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setLoadingSongLabel(null);
      }
    },
    [cancelActiveCountIn, extractYoutubeVideosFromSong, isOnline, loadScoreFromBytes, masterVolume]
  );

  // Boot alphaTab with SoundFont3 (sonivox.sf3) + IndexedDB library
  useEffect(() => {
    if (!scoreHostRef.current || !alphaTabHostRef.current) return;

    installAudioMasteringHook();

    let cancelled = false;
    let fallbackAttempted = false;

    const settings = new alphaTab.Settings();
    settings.core.fontDirectory = `${import.meta.env.BASE_URL}font/`;
    settings.core.useWorkers = true;
    settings.notation.elements.set(alphaTab.NotationElement.TrackNames, true);
    settings.player.enablePlayer = true;
    settings.player.soundFont = `${import.meta.env.BASE_URL}soundfont/sonivox.sf3`;
    settings.player.scrollElement = scoreHostRef.current;
    settings.player.enableCursor = true;
    settings.player.enableAnimatedBeatCursor = true;
    settings.player.enableElementHighlighting = true;
    settings.player.scrollMode = alphaTab.ScrollMode.Continuous;
    settings.player.positionUpdateIntervalInMilliseconds = 50;

    const api = new alphaTab.AlphaTabApi(alphaTabHostRef.current, settings);
    apiRef.current = api;
    api.masterVolume = 0.9;
    api.metronomeVolume = 0;
    api.countInVolume = 0;

    // Songsterr-style rectangular frame highlighting the currently played beat/note
    const noteBoxEl = document.createElement('div');
    noteBoxEl.className = 'at-note-box';
    noteBoxEl.style.opacity = '0';

    const updateNoteBox = (beatBounds: alphaTab.rendering.BeatBounds) => {
      const barBounds = beatBounds.barBounds.masterBarBounds.visualBounds;
      const rawWidth = beatBounds.visualBounds?.w ?? 16;
      const boxW = Math.max(22, Math.round(rawWidth + 8));
      const boxX = Math.max(0, Math.round(beatBounds.onNotesX - boxW / 2));
      const boxY = Math.max(0, Math.round(barBounds.y + 2));
      const boxH = Math.max(18, Math.round(barBounds.h - 4));
      noteBoxEl.style.opacity = '1';
      noteBoxEl.style.width = `${boxW}px`;
      noteBoxEl.style.height = `${boxH}px`;
      noteBoxEl.style.transform = `translate3d(${boxX}px, ${boxY}px, 0)`;
    };

    api.customCursorHandler = {
      onAttach(cursors) {
        const wrapperEl = (cursors.cursorWrapper as unknown as { element?: HTMLElement })?.element;
        if (wrapperEl && !noteBoxEl.isConnected) {
          wrapperEl.appendChild(noteBoxEl);
        }
      },
      onDetach() {
        noteBoxEl.remove();
      },
      placeBarCursor(barCursor, beatBounds) {
        const barBounds = beatBounds.barBounds.masterBarBounds.visualBounds;
        barCursor.setBounds(barBounds.x, barBounds.y, barBounds.w, barBounds.h);
      },
      placeBeatCursor(beatCursor, beatBounds, startBeatX) {
        const barBounds = beatBounds.barBounds.masterBarBounds.visualBounds;
        beatCursor.transitionToX(0, startBeatX);
        beatCursor.setBounds(startBeatX, barBounds.y, 1, barBounds.h);
        updateNoteBox(beatBounds);
      },
      transitionBeatCursor(beatCursor, beatBounds, startBeatX, nextBeatX, duration, cursorMode) {
        const factor = Number(cursorMode) === 1 ? 2 : 1;
        const targetX = startBeatX + (nextBeatX - startBeatX) * factor;
        beatCursor.transitionToX(duration * factor, targetX);
        updateNoteBox(beatBounds);
      },
    };

    api.soundFontLoad.on((args) => {
      if (cancelled) return;
      if (args.total > 0) {
        setSoundFontProgress(Math.min(99, Math.round((args.loaded / args.total) * 100)));
      }
    });

    api.soundFontLoaded.on(() => {
      if (cancelled) return;
      setSoundFontReady(true);
      setSoundFontProgress(100);
    });

    api.playerReady.on(() => {
      if (cancelled) return;
      setPlayerReady(true);
    });

    api.midiLoaded.on(() => {
      if (cancelled) return;
      const restore = pendingMidiRestoreRef.current;
      if (!restore) return;
      pendingMidiRestoreRef.current = null;

      const score = scoreRef.current;
      if (score) {
        for (const tr of score.tracks) {
          const c = configsRef.current[tr.index];
          if (!c) continue;
          api.changeTrackVolume([tr], c.volume);
          api.changeTrackMute([tr], c.muted);
          api.changeTrackSolo([tr], c.solo);
        }
      }

      api.playbackRange = restore.savedRange;
      api.isLooping = restore.savedLooping;
      api.playbackSpeed = targetBpmRef.current / Math.max(1, baseTempoBpmRef.current);

      if (restore.savedTick > 0) {
        api.tickPosition = restore.savedTick;
      }
      if (restore.wasPlaying) {
        api.play();
      }
    });

    api.playerStateChanged.on((args) => {
      const playing = args.state === alphaTab.synth.PlayerState.Playing;
      setIsPlaying(playing);
      if (!playing) {
        lastMetronomeSlotRef.current = null;
      }
    });

    api.playerFinished.on(() => {
      setIsPlaying(false);
      lastMetronomeSlotRef.current = null;
    });

    api.activeBeatsChanged.on((args) => {
      const targetIdx = focusTrackIndexRef.current;
      const beat =
        args.activeBeats.find((b) => b.voice.bar.staff.track.index === targetIdx) ??
        args.activeBeats[0] ??
        null;
      if (beat) {
        setSnapshot((prev) => ({
          ...prev,
          beat,
          nextBeat: beat.nextBeat,
        }));
      }
    });

    api.beatMouseDown.on((beat) => {
      lastManualSeekAtRef.current = performance.now();
      prevLoopTickRef.current = null;
      lastMetronomeSlotRef.current = null;
      const score = scoreRef.current;
      if (!beat || !score) return;
      const barInfo = findMasterBarForTick(score, beat.absolutePlaybackStart);
      setSnapshot((prev) => ({
        ...prev,
        beat,
        nextBeat: beat.nextBeat,
        barIndex: barInfo.barIndex,
        beatInBar: barInfo.beatInBar,
        beatsPerBar: barInfo.beatsPerBar,
      }));
    });

    api.playerPositionChanged.on((args) => {
      const score = scoreRef.current;
      if (!score) return;
      const barInfo = findMasterBarForTick(score, args.currentTick);
      const totalBars = score.masterBars.length;
      const tempoBpm = score.tempo || baseTempoBpmRef.current;
      const msBucket = Math.floor(args.currentTime / 250);
      const last = lastSnapshotCommitRef.current;

      // Throttle React commits so 1,900+ line App & HUD only re-render on meaningful changes
      if (
        barInfo.barIndex !== last.barIndex ||
        barInfo.beatInBar !== last.beatInBar ||
        barInfo.beatsPerBar !== last.beatsPerBar ||
        totalBars !== last.totalBars ||
        tempoBpm !== last.tempoBpm ||
        msBucket !== last.msBucket ||
        args.endTime !== last.endMs
      ) {
        lastSnapshotCommitRef.current = {
          barIndex: barInfo.barIndex,
          beatInBar: barInfo.beatInBar,
          beatsPerBar: barInfo.beatsPerBar,
          totalBars,
          tempoBpm,
          msBucket,
          endMs: args.endTime,
        };
        setSnapshot((prev) => ({
          ...prev,
          barIndex: barInfo.barIndex,
          totalBars,
          beatInBar: barInfo.beatInBar,
          beatsPerBar: barInfo.beatsPerBar,
          currentMs: args.currentTime,
          endMs: args.endTime,
          tempoBpm,
        }));
      }

      // Customizable Web Audio metronome synced with playback ticks & subdivisions
      if (metronomeOnRef.current && api.playerState === alphaTab.synth.PlayerState.Playing) {
        const slot = resolveMetronomeSlot(
          score,
          args.currentTick,
          barInfo,
          metronomeConfigRef.current.subdivision
        );
        if (slot && slot.slotKey !== lastMetronomeSlotRef.current) {
          lastMetronomeSlotRef.current = slot.slotKey;
          playMetronomeClick(metronomeConfigRef.current, slot.kind);
        }
      }

      // Progressive BPM Speed Trainer loop wrap detection
      const st = speedTrainerRef.current;
      const range = api.playbackRange;
      if (st.enabled && api.isLooping && range && api.playerState === alphaTab.synth.PlayerState.Playing) {
        const wrapped = isLoopWrapDetected({
          prevTick: prevLoopTickRef.current,
          currentTick: args.currentTick,
          rangeStartTick: range.startTick,
          rangeEndTick: range.endTick,
          recentlySeeked: performance.now() - lastManualSeekAtRef.current < 400,
        });
        if (wrapped) {
          const nextPass = st.currentLoopPass + 1;
          if (nextPass >= st.loopsPerStep) {
            const currentBpm = targetBpmRef.current;
            const nextBpm = Math.min(st.goalBpm, currentBpm + st.stepBpm);
            if (nextBpm > currentBpm) {
              targetBpmRef.current = nextBpm;
              setTargetBpm(nextBpm);
              api.playbackSpeed = nextBpm / Math.max(1, baseTempoBpmRef.current);
            }
            const nextState = { ...st, currentLoopPass: 0 };
            speedTrainerRef.current = nextState;
            setSpeedTrainer(nextState);
          } else {
            const nextState = { ...st, currentLoopPass: nextPass };
            speedTrainerRef.current = nextState;
            setSpeedTrainer(nextState);
          }
        }
        prevLoopTickRef.current = args.currentTick;
      } else {
        prevLoopTickRef.current = null;
      }
    });

    api.playbackRangeChanged.on((args) => {
      lastManualSeekAtRef.current = performance.now();
      prevLoopTickRef.current = null;
      setHasRange(Boolean(args.playbackRange));
    });

    api.error.on((event) => {
      const msg = event instanceof Error ? event.message : String(event);
      if (!fallbackAttempted && /soundfont/i.test(msg)) {
        fallbackAttempted = true;
        api.loadSoundFont(`${import.meta.env.BASE_URL}soundfont/sonivox.sf2`, false);
        return;
      }
      setError(msg);
    });

    void (async () => {
      try {
        const { folders: loadedFolders, songs: loadedSongs } = await initializeAndLoadLibrary(
          import.meta.env.BASE_URL
        );
        librarySongsRef.current = loadedSongs;
        setFolders(loadedFolders);
        setLibrarySongs(loadedSongs);

        const activeInitialPool = loadedSongs.filter((s) => !s.deletedAt);
        const mostRecentPlayed = [...activeInitialPool]
          .filter((s) => typeof s.lastPlayedAt === 'number')
          .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))[0];
        const initialSong =
          mostRecentPlayed ??
          activeInitialPool.find((s) => s.id === 'builtin-creep-radiohead') ??
          activeInitialPool[0];
        if (initialSong) {
          const videos = extractYoutubeVideosFromSong(initialSong);
          setYoutubeVideos(videos);
          setSelectedYoutubeVideoId(
            initialSong.selectedYoutubeVideoId &&
              videos.some((v) => v.videoId === initialSong.selectedYoutubeVideoId)
              ? initialSong.selectedYoutubeVideoId
              : videos[0]?.videoId ?? ''
          );
          const bytes =
            initialSong.fileFormat === 'binary-base64'
              ? base64ToUint8(initialSong.payload)
              : new TextEncoder().encode(initialSong.payload);
          await loadScoreFromBytes(initialSong.fileName, bytes, initialSong.title, {
            source: initialSong.source,
            librarySongId: initialSong.id,
            songsterrSongId: initialSong.songsterrSongId,
            fileFormat: initialSong.fileFormat,
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      cancelled = true;
      countInHandleRef.current?.cancel();
      countInHandleRef.current = null;
      if (midiReloadTimerRef.current !== null) {
        window.clearTimeout(midiReloadTimerRef.current);
        midiReloadTimerRef.current = null;
      }
      api.destroy();
      apiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handlePreviewMidi(midi: number) {
    const api = apiRef.current;
    if (!api?.player || !soundFontReady) return;
    const focusTrack = scoreRef.current?.tracks[focusTrackIndexRef.current];
    const focusCfg = configsRef.current[focusTrackIndexRef.current];
    const isPercussion = Boolean(focusTrack?.staves[0]?.isPercussion || focusCfg?.role === 'drums');
    const program = focusCfg?.program ?? 33;
    api.player.playOneTimeMidiFile(buildPreviewMidiFile(midi, program, isPercussion));
  }

  function handleTargetBpmChange(nextBpm: number) {
    const clamped = Math.max(30, Math.min(240, Math.round(nextBpm)));
    targetBpmRef.current = clamped;
    setTargetBpm(clamped);
    if (apiRef.current) {
      apiRef.current.playbackSpeed = clamped / Math.max(1, baseTempoBpmRef.current);
    }
  }

  function handleToggleSpeedTrainer() {
    const prev = speedTrainerRef.current;
    const nextEnabled = !prev.enabled;
    if (nextEnabled) {
      if (!hasRange) {
        handleLoopCurrentBar();
      } else if (!isLooping && apiRef.current) {
        apiRef.current.isLooping = true;
        setIsLooping(true);
      }
      const start = Math.max(30, Math.min(prev.goalBpm, prev.startBpm));
      handleTargetBpmChange(start);
      prevLoopTickRef.current = null;
      const next: SpeedTrainerConfig = {
        ...prev,
        enabled: true,
        startBpm: start,
        currentLoopPass: 0,
      };
      speedTrainerRef.current = next;
      setSpeedTrainer(next);
    } else {
      const next: SpeedTrainerConfig = { ...prev, enabled: false, currentLoopPass: 0 };
      speedTrainerRef.current = next;
      setSpeedTrainer(next);
    }
  }

  function handleUpdateSpeedTrainer(patch: Partial<SpeedTrainerConfig>) {
    const prev = speedTrainerRef.current;
    const merged: SpeedTrainerConfig = { ...prev, ...patch };
    if (merged.startBpm > merged.goalBpm) {
      if (patch.startBpm !== undefined) {
        merged.goalBpm = merged.startBpm;
      } else {
        merged.startBpm = merged.goalBpm;
      }
    }
    speedTrainerRef.current = merged;
    setSpeedTrainer(merged);
    if (patch.startBpm !== undefined && merged.currentLoopPass === 0) {
      handleTargetBpmChange(merged.startBpm);
    }
  }

  function handleResetSpeedTrainer() {
    prevLoopTickRef.current = null;
    const prev = speedTrainerRef.current;
    handleTargetBpmChange(prev.startBpm);
    const next: SpeedTrainerConfig = { ...prev, currentLoopPass: 0 };
    speedTrainerRef.current = next;
    setSpeedTrainer(next);
  }

  const handleLiveMatchChange = useCallback(
    (status: LiveNoteMatchStatus) => {
      setLiveMatchStatus(status);
    },
    []
  );

  function handleMasteringPresetChange(preset: MasteringPreset) {
    setMasteringPresetState(preset);
    setMasteringPreset(preset);
  }

  function handleMasterVolumeChange(nextVolume: number) {
    setMasterVolume(nextVolume);
    if (apiRef.current) {
      apiRef.current.masterVolume = nextVolume;
    }
  }

  function cancelActiveCountIn() {
    countInHandleRef.current?.cancel();
    countInHandleRef.current = null;
    setCountingIn(false);
  }

  function handleToggleMetronome() {
    const next = !metronomeOn;
    setMetronomeOn(next);
    metronomeOnRef.current = next;
    lastMetronomeSlotRef.current = null;
    if (apiRef.current) {
      apiRef.current.metronomeVolume = 0;
    }
    if (next) {
      preloadMetronomeAudio();
      playMetronomeClick(metronomeConfigRef.current, 'downbeat');
    }
  }

  function handleUpdateMetronomeConfig(patch: Partial<MetronomeConfig>) {
    const merged: MetronomeConfig = { ...metronomeConfigRef.current, ...patch };
    metronomeConfigRef.current = merged;
    setMetronomeConfig(merged);
    saveMetronomeConfig(merged);
    if (patch.sound !== undefined) {
      playMetronomeClick(merged, 'downbeat');
    }
  }

  function handleToggleCountIn() {
    const next = !countInOn;
    setCountInOn(next);
    if (next) {
      preloadMetronomeAudio();
    } else {
      cancelActiveCountIn();
    }
    if (apiRef.current) {
      apiRef.current.countInVolume = 0;
    }
  }

  function handleTogglePlayPause() {
    const api = apiRef.current;
    if (!api) return;

    if (countingIn) {
      cancelActiveCountIn();
      return;
    }

    if (isPlaying) {
      api.pause();
      return;
    }

    if (!countInOn) {
      api.play();
      return;
    }

    cancelActiveCountIn();
    setCountingIn(true);
    const beatsPerBar = Math.max(1, snapshot.beatsPerBar || 4);
    const startBarIndex = snapshot.barIndex;

    countInHandleRef.current = scheduleCountIn(metronomeConfigRef.current, {
      beatsPerBar,
      bpm: targetBpmRef.current,
      onVisualBeat: (beatIdx) => {
        setSnapshot((prev) => ({ ...prev, beatInBar: beatIdx }));
      },
      onComplete: () => {
        countInHandleRef.current = null;
        setCountingIn(false);
        lastMetronomeSlotRef.current = `${startBarIndex}:0:0`;
        api.play();
      },
    });
  }

  function handleToggleLoop() {
    const next = !isLooping;
    setIsLooping(next);
    if (apiRef.current) {
      apiRef.current.isLooping = next;
    }
  }

  function handleLoopCurrentBar() {
    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score) return;

    const mb = score.masterBars[snapshot.barIndex];
    if (!mb) return;
    const range = new alphaTab.synth.PlaybackRange();
    range.startTick = mb.start;
    range.endTick = mb.start + mb.calculateDuration();
    api.playbackRange = range;
    api.isLooping = true;
    setHasRange(true);
    setIsLooping(true);
  }

  function handleClearLoop() {
    const api = apiRef.current;
    if (!api) return;
    api.playbackRange = null;
    api.isLooping = false;
    setHasRange(false);
    setIsLooping(false);
    prevLoopTickRef.current = null;
    if (speedTrainerRef.current.enabled) {
      const next = { ...speedTrainerRef.current, enabled: false, currentLoopPass: 0 };
      speedTrainerRef.current = next;
      setSpeedTrainer(next);
    }
  }

  function handleToggleTrackVisible(trackIndex: number) {
    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score) return;

    const exists = visibleIndexesRef.current.includes(trackIndex);
    let nextVisible: number[];
    if (exists) {
      if (visibleIndexesRef.current.length === 1) return;
      nextVisible = visibleIndexesRef.current.filter((idx) => idx !== trackIndex);
    } else {
      nextVisible = [...visibleIndexesRef.current, trackIndex].sort((a, b) => a - b);
    }

    visibleIndexesRef.current = nextVisible;
    setVisibleTrackIndexes(nextVisible);
    api.renderScore(score, nextVisible);

    if (!nextVisible.includes(focusTrackIndexRef.current)) {
      const nextFocus = nextVisible[0] ?? 0;
      focusTrackIndexRef.current = nextFocus;
      setFocusTrackIndex(nextFocus);
    }
  }

  function handleChangePracticeMode(nextMode: InstrumentPracticeMode) {
    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score) return;

    const { visible, focus, resolvedMode } = getTracksForPracticeMode(
      score,
      configsRef.current,
      nextMode
    );

    if (resolvedMode === 'guitar') {
      const nextConfigs = { ...configsRef.current };
      let changed = false;
      for (const idx of visible) {
        const cfg = nextConfigs[idx];
        if (cfg && cfg.displayMode !== 'both') {
          nextConfigs[idx] = { ...cfg, displayMode: 'both' };
          changed = true;
        }
      }
      if (changed) {
        configsRef.current = nextConfigs;
        setConfigs(nextConfigs);
      }
      applyAdaptationsToScore(score, configsRef.current, api.settings);
    }

    visibleIndexesRef.current = visible;
    focusTrackIndexRef.current = focus;
    practiceModeRef.current = resolvedMode;
    setVisibleTrackIndexes(visible);
    setFocusTrackIndex(focus);
    setPracticeMode(resolvedMode);

    if (resolvedMode === 'drums') {
      setShowFretboard(true);
    }

    api.renderScore(score, visible);

    const track = score.tracks[focus];
    if (track) {
      const bar = track.staves[0]?.bars[snapshot.barIndex] ?? track.staves[0]?.bars[0];
      const beat = bar?.voices[0]?.beats.find((b) => !b.isRest) ?? bar?.voices[0]?.beats[0] ?? null;
      if (beat) {
        setSnapshot((prev) => ({
          ...prev,
          beat,
          nextBeat: beat.nextBeat,
        }));
      }
    }
  }

  function handleApplyPresetVisibility(preset: 'bass' | 'guitar' | 'drums' | 'rhythm' | 'all') {
    if (preset === 'bass' || preset === 'guitar' || preset === 'drums' || preset === 'all') {
      handleChangePracticeMode(preset);
      return;
    }

    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score) return;

    const rhythm = score.tracks.filter((t) => {
      const role = configsRef.current[t.index]?.role;
      return role === 'bass' || role === 'drums';
    });
    const nextVisible = rhythm.length ? rhythm.map((t) => t.index) : [0];

    visibleIndexesRef.current = nextVisible;
    setVisibleTrackIndexes(nextVisible);
    api.renderScore(score, nextVisible);

    const bassIdx = nextVisible.find((idx) => configsRef.current[idx]?.role === 'bass');
    const nextFocus = bassIdx ?? nextVisible[0] ?? 0;
    focusTrackIndexRef.current = nextFocus;
    setFocusTrackIndex(nextFocus);
  }

  function handleScoreZoomChange(nextZoom: number) {
    setScoreZoom(nextZoom);
    const api = apiRef.current;
    if (!api) return;
    api.settings.display.scale = nextZoom;
    api.updateSettings();
    api.render();
  }

  async function handleExportPdf() {
    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score || exportingPdf) return;
    setExportingPdf(true);
    setError('');
    try {
      const modeLabel =
        practiceMode === 'guitar'
          ? 'Guitare (Tablature + Partition)'
          : practiceMode === 'drums'
          ? 'Batterie'
          : practiceMode === 'all'
          ? 'Partition complète'
          : 'Basse (Tablature + Partition)';
      await exportScoreToPdf(score, visibleIndexesRef.current, api.settings, {
        baseUrl: import.meta.env.BASE_URL,
        title: scoreTitle,
        artist: score.artist,
        tempoBpm: targetBpm,
        modeLabel,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingPdf(false);
    }
  }

  function handleSelectFocusTrack(trackIndex: number) {
    focusTrackIndexRef.current = trackIndex;
    setFocusTrackIndex(trackIndex);
    const score = scoreRef.current;
    const track = score?.tracks[trackIndex];
    if (track) {
      const bar = track.staves[0]?.bars[snapshot.barIndex] ?? track.staves[0]?.bars[0];
      const beat = bar?.voices[0]?.beats.find((b) => !b.isRest) ?? bar?.voices[0]?.beats[0] ?? null;
      if (beat) {
        setSnapshot((prev) => ({
          ...prev,
          beat,
          nextBeat: beat.nextBeat,
        }));
      }
    }
  }

  function handleUpdateTrackConfig(
    trackIndex: number,
    patch: Partial<TrackAdaptationConfig>,
    reRenderScore: boolean
  ) {
    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score) return;

    const current = configsRef.current[trackIndex];
    if (!current) return;
    const updated: TrackAdaptationConfig = { ...current, ...patch };
    const nextConfigs = { ...configsRef.current, [trackIndex]: updated };
    configsRef.current = nextConfigs;
    setConfigs(nextConfigs);

    const targetTrack = score.tracks[trackIndex];
    if (!targetTrack) return;

    if (patch.volume !== undefined) {
      api.changeTrackVolume([targetTrack], patch.volume);
    }
    if (patch.muted !== undefined) {
      api.changeTrackMute([targetTrack], patch.muted);
    }
    if (patch.solo !== undefined) {
      api.changeTrackSolo([targetTrack], patch.solo);
    }

    if (reRenderScore) {
      const needsMidiReload = patch.program !== undefined;
      if (needsMidiReload && !pendingMidiRestoreRef.current) {
        pendingMidiRestoreRef.current = {
          wasPlaying: api.playerState === alphaTab.synth.PlayerState.Playing,
          savedTick: api.tickPosition,
          savedRange: api.playbackRange,
          savedLooping: api.isLooping,
        };
      }
      applyAdaptationsToScore(score, nextConfigs, api.settings);
      api.renderScore(score, visibleIndexesRef.current);
      if (needsMidiReload) {
        if (midiReloadTimerRef.current !== null) {
          window.clearTimeout(midiReloadTimerRef.current);
        }
        midiReloadTimerRef.current = window.setTimeout(() => {
          midiReloadTimerRef.current = null;
          apiRef.current?.loadMidiForScore();
        }, 80);
      }
    }
  }

  async function batchImportEntries(
    items: Array<{ fileName: string; bytes: Uint8Array; sourceLabel?: string }>,
    source: SongSourceType
  ): Promise<number> {
    const api = apiRef.current;
    if (!api) return 0;

    let importedCount = 0;
    const duplicates: string[] = [];
    const failed: Array<{ fileName: string; reason: string }> = [];
    let firstLoaded: { fileName: string; bytes: Uint8Array; title: string; songId: string } | null = null;

    for (const item of items) {
      const lower = item.fileName.toLowerCase();
      try {
        if (lower.endsWith('.har') || lower.endsWith('.txt')) {
          const text = new TextDecoder().decode(item.bytes);
          const candidates = parseSongsterrHar(text, item.fileName);
          for (const cand of candidates) {
            const dup = findDuplicateSong(librarySongsRef.current, {
              title: cand.title,
              artist: cand.artist,
              songsterrSongId: cand.songId,
              payload: cand.musicXml,
            });
            if (dup) {
              duplicates.push(`${cand.title} — ${cand.artist}`);
              continue;
            }
            const slug = `${cand.title}-${cand.artist}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
            const saved = await handleSaveSongToLibrary({
              title: cand.title,
              artist: cand.artist,
              style: 'Rock Alternatif',
              folderId: '',
              difficulty: 'Intermédiaire',
              mastery: 'nouveau',
              favorite: false,
              tempoBpm: cand.tempoBpm,
              tuningLabel: formatTuningLabel(cand.bassTuning),
              measureCount: cand.measureCount,
              trackCount: cand.trackCount,
              hasBassTrack: cand.hasBassTrack,
              source,
              fileFormat: 'musicxml',
              fileName: `${slug}.musicxml`,
              songsterrSongId: cand.songId,
              payload: cand.musicXml,
              songsterrJsonPayload: JSON.stringify(cand.songJson, null, 2),
            });
            if (!firstLoaded) {
              firstLoaded = {
                fileName: saved.fileName,
                bytes: new TextEncoder().encode(cand.musicXml),
                title: saved.title,
                songId: saved.id,
              };
            }
            importedCount++;
          }
          continue;
        }

        let parsed: alphaTab.model.Score;
        let fileFormat: SongContentFormat = 'binary-base64';
        let payload = '';
        let songsterrJsonPayload: string | undefined;

        if (lower.endsWith('.json')) {
          const text = new TextDecoder().decode(item.bytes);
          const xml = songsterrJsonToMusicXml(JSON.parse(text));
          parsed = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
            new TextEncoder().encode(xml),
            api.settings
          );
          fileFormat = 'musicxml';
          payload = xml;
          songsterrJsonPayload = text;
        } else if (lower.endsWith('.atx')) {
          const tex = new TextDecoder().decode(item.bytes);
          const imp = new alphaTab.importer.AlphaTexImporter();
          imp.initFromString(tex, api.settings);
          parsed = imp.readScore();
          fileFormat = 'alphatex';
          payload = tex;
        } else if (lower.endsWith('.musicxml') || lower.endsWith('.xml')) {
          parsed = alphaTab.importer.ScoreLoader.loadScoreFromBytes(item.bytes, api.settings);
          fileFormat = 'musicxml';
          payload = new TextDecoder().decode(item.bytes);
        } else {
          parsed = alphaTab.importer.ScoreLoader.loadScoreFromBytes(item.bytes, api.settings);
          fileFormat = 'binary-base64';
          payload = uint8ToBase64(item.bytes);
        }

        const initialCfgs = buildInitialAdaptations(parsed);
        const title = parsed.title?.trim() || item.fileName.replace(/\.[^.]+$/, '');
        const artist = parsed.artist?.trim() || 'Artiste inconnu';
        const dup = findDuplicateSong(librarySongsRef.current, { title, artist, payload });
        if (dup) {
          duplicates.push(`${title} — ${artist}`);
          continue;
        }

        const bassTr = parsed.tracks.find((t) => initialCfgs[t.index]?.role === 'bass');
        const saved = await handleSaveSongToLibrary({
          title,
          artist,
          style: 'Rock Alternatif',
          folderId: '',
          difficulty: 'Intermédiaire',
          mastery: 'nouveau',
          favorite: false,
          tempoBpm: Math.round(parsed.tempo || 120),
          tuningLabel: formatTuningLabel(bassTr?.staves[0]?.tuning),
          measureCount: parsed.masterBars.length,
          trackCount: parsed.tracks.length,
          hasBassTrack: Boolean(bassTr),
          source,
          fileFormat,
          fileName: item.fileName,
          payload,
          songsterrJsonPayload,
        });
        if (!firstLoaded) {
          firstLoaded = {
            fileName: item.fileName,
            bytes: item.bytes,
            title: saved.title,
            songId: saved.id,
          };
        }
        importedCount++;
      } catch (err) {
        failed.push({
          fileName: item.fileName,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }

    setBatchReport({
      sourceLabel: source === 'github' ? 'GitHub' : source === 'har' ? 'HAR' : 'Fichiers locaux',
      imported: importedCount,
      duplicates,
      failed,
    });

    if (firstLoaded) {
      await loadScoreFromBytes(firstLoaded.fileName, firstLoaded.bytes, firstLoaded.title, {
        source,
        librarySongId: firstLoaded.songId,
      });
    }
    return importedCount;
  }

  async function handleLocalFilesChange(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    if (fileList.length === 1) {
      const file = fileList[0];
      const bytes = new Uint8Array(await file.arrayBuffer());
      await loadScoreFromBytes(file.name, bytes, file.name, { source: 'local' });
      setActiveView('practice');
      return;
    }

    const items = await Promise.all(
      Array.from(fileList).map(async (file) => ({
        fileName: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      }))
    );
    const count = await batchImportEntries(items, 'local');
    setActiveView('library');
    setNotice(`${count} morceau(x) importé(s) dans votre bibliothèque.`);
  }

  async function handleSaveSongToLibrary(
    songData: Omit<LibrarySong, 'id' | 'createdAt'>,
    newFolderName?: string
  ): Promise<LibrarySong> {
    const duplicate = findDuplicateSong(librarySongsRef.current, {
      title: songData.title,
      artist: songData.artist,
      songsterrSongId: songData.songsterrSongId,
      payload: songData.payload,
    });

    if (duplicate) {
      throw new Error(
        `Impossible d'importer deux fois le même morceau : « ${duplicate.title} — ${duplicate.artist} » existe déjà.`
      );
    }

    let targetFolderId = songData.folderId;
    if (newFolderName) {
      const folder: LibraryFolder = {
        id: `folder-${Date.now()}`,
        name: newFolderName,
        createdAt: Date.now(),
      };
      await saveLibraryFolder(folder);
      setFolders((prev) => [...prev, folder]);
      targetFolderId = folder.id;
    } else if (!targetFolderId && folders[0]) {
      targetFolderId = folders[0].id;
    }

    const saved: LibrarySong = {
      ...songData,
      folderId: targetFolderId,
      id: `song-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
    };
    await saveLibrarySong(saved);
    setLibrarySongs((prev) => {
      const next = [saved, ...prev];
      librarySongsRef.current = next;
      return next;
    });
    return saved;
  }

  async function loadCourseHarPack(pack: CourseHarPackKey) {
    const cached = courseHarCacheRef.current[pack];
    if (cached) return cached;
    const res = await fetch(`${import.meta.env.BASE_URL}${COURSE_HAR_PACK_PATHS[pack]}`);
    if (!res.ok) {
      throw new Error(`Impossible de charger le pack HAR du cours (${res.status}).`);
    }
    const text = await res.text();
    const parsed = parseSongsterrHar(
      text,
      pack === 'pack1' ? 'musique_cours.har' : 'cours_full.har'
    ).filter(
      (c) => c.songId === undefined || !COURSE_HAR_EXCLUDED_SONG_IDS.has(c.songId)
    );
    courseHarCacheRef.current[pack] = parsed;
    return parsed;
  }

  async function loadAllCourseHarCandidates() {
    const [p1, p2] = await Promise.all([
      loadCourseHarPack('pack1'),
      loadCourseHarPack('pack2'),
    ]);
    const seen = new Set<number>();
    const merged: ReturnType<typeof parseSongsterrHar> = [];
    for (const c of [...p1, ...p2]) {
      if (c.songId !== undefined) {
        if (COURSE_HAR_EXCLUDED_SONG_IDS.has(c.songId) || seen.has(c.songId)) {
          continue;
        }
        seen.add(c.songId);
      }
      merged.push(c);
    }
    return merged;
  }

  async function handleImportCourseHarPack() {
    if (importingCoursePack) return;
    setImportingCoursePack(true);
    setError('');
    try {
      const candidates = await loadAllCourseHarCandidates();
      let imported = 0;
      const duplicates: string[] = [];
      for (const cand of candidates) {
        const dup = findDuplicateSong(librarySongsRef.current, {
          title: cand.title,
          artist: cand.artist,
          songsterrSongId: cand.songId,
          payload: cand.musicXml,
        });
        if (dup) {
          duplicates.push(`${cand.title} — ${cand.artist}`);
          continue;
        }
        const meta = cand.songId !== undefined ? COURSE_HAR_SONGS[cand.songId] : undefined;
        const slug = `${meta?.title ?? cand.title}-${meta?.artist ?? cand.artist}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-');
        await handleSaveSongToLibrary({
          title: meta?.title ?? cand.title,
          artist: meta?.artist ?? cand.artist,
          style: meta?.style ?? 'Funk / Soul',
          folderId: '',
          difficulty: 'Intermédiaire',
          mastery: 'nouveau',
          favorite: false,
          tempoBpm: cand.tempoBpm,
          tuningLabel: formatTuningLabel(cand.bassTuning),
          measureCount: cand.measureCount,
          trackCount: cand.trackCount,
          hasBassTrack: cand.hasBassTrack,
          source: 'har',
          fileFormat: 'musicxml',
          fileName: `${slug}.musicxml`,
          songsterrSongId: cand.songId,
          tags: cand.tags,
          hasLyrics: cand.hasLyrics,
          youtubeVideos: cand.youtubeVideos,
          selectedYoutubeVideoId: cand.youtubeVideos[0]?.videoId,
          payload: cand.musicXml,
          songsterrJsonPayload: JSON.stringify(cand.songJson, null, 2),
        });
        imported++;
      }
      setBatchReport({
        sourceLabel: 'Pack 31 morceaux du cours',
        imported,
        duplicates,
        failed: [],
      });
      setNotice(
        imported > 0
          ? `${imported} morceau(x) du cours ajouté(s) à votre bibliothèque.`
          : 'Les 31 morceaux du cours sont déjà présents dans votre bibliothèque.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingCoursePack(false);
    }
  }

  async function handleOpenCourseHarSong(songId: number) {
    setOpeningHarSongId(songId);
    setError('');
    try {
      const existing = librarySongsRef.current.find(
        (s) => !s.deletedAt && s.songsterrSongId === songId
      );
      if (existing) {
        await playLibrarySong(existing);
        return;
      }

      const meta = COURSE_HAR_SONGS[songId];
      const candidates = meta?.pack
        ? await loadCourseHarPack(meta.pack)
        : await loadAllCourseHarCandidates();
      const cand = candidates.find((c) => c.songId === songId);
      if (!cand) {
        throw new Error(`Morceau #${songId} introuvable dans les packs HAR du cours.`);
      }
      const slug = `${meta?.title ?? cand.title}-${meta?.artist ?? cand.artist}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-');
      const saved = await handleSaveSongToLibrary({
        title: meta?.title ?? cand.title,
        artist: meta?.artist ?? cand.artist,
        style: meta?.style ?? 'Funk / Soul',
        folderId: '',
        difficulty: 'Intermédiaire',
        mastery: 'nouveau',
        favorite: false,
        tempoBpm: cand.tempoBpm,
        tuningLabel: formatTuningLabel(cand.bassTuning),
        measureCount: cand.measureCount,
        trackCount: cand.trackCount,
        hasBassTrack: cand.hasBassTrack,
        source: 'har',
        fileFormat: 'musicxml',
        fileName: `${slug}.musicxml`,
        songsterrSongId: cand.songId,
        tags: cand.tags,
        hasLyrics: cand.hasLyrics,
        youtubeVideos: cand.youtubeVideos,
        selectedYoutubeVideoId: cand.youtubeVideos[0]?.videoId,
        payload: cand.musicXml,
        songsterrJsonPayload: JSON.stringify(cand.songJson, null, 2),
      });
      await playLibrarySong(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setOpeningHarSongId(null);
    }
  }

  const focusTrack = tracks[focusTrackIndex] ?? tracks[0] ?? null;
  const activeSongsCount = librarySongs.filter((s) => !s.deletedAt).length;
  const isExerciseMode = activeView === 'parcours' && activeExercise !== null;
  const showScoreSurface = activeView === 'practice' || isExerciseMode;

  // Flush any deferred alphaTab render & reflow whenever the score surface becomes visible or resizes
  useEffect(() => {
    if (!showScoreSurface) return;
    const host = scoreHostRef.current;
    const api = apiRef.current;
    if (!host || !api) return;

    const flushVisibleRender = () => {
      const width = host.clientWidth;
      if (width < 120) return;

      const pending = pendingScoreRenderRef.current;
      if (pending) {
        pendingScoreRenderRef.current = null;
        needsVisibleRerenderRef.current = false;
        api.renderScore(pending.score, pending.visible);
        return;
      }

      if (
        scoreRef.current &&
        (needsVisibleRerenderRef.current ||
          (alphaTabHostRef.current && alphaTabHostRef.current.clientHeight < 40))
      ) {
        needsVisibleRerenderRef.current = false;
        api.render();
      }
    };

    const raf1 = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(flushVisibleRender);
    });

    const observer = new ResizeObserver(() => {
      if (host.clientWidth >= 120 && (pendingScoreRenderRef.current || needsVisibleRerenderRef.current)) {
        flushVisibleRender();
      }
    });
    observer.observe(host);

    return () => {
      window.cancelAnimationFrame(raf1);
      observer.disconnect();
    };
  }, [showScoreSurface, isExerciseMode, activeExercise?.alphaTex]);

  const homeCompletedObligatory = Object.entries(courseProgress.sessions).filter(
    ([id, entry]) => !id.endsWith('-F') && entry.declared.completed
  ).length;
  const homeMeasuredSeconds =
    Object.values(courseProgress.sessions).reduce(
      (acc, entry) => acc + (entry.measured.practiceSeconds || 0),
      0
    ) + (timerRunning ? elapsedSeconds : 0);

  return (
    <div
      className={`min-h-screen bg-[#0d0b12] text-[#ede9f5] ${
        showScoreSurface ? 'pb-24' : 'pb-12'
      }`}
    >
      {/* Strict 3-zone Top Bar: Gallu Brand — 4 nav links — 1 unified Import menu */}
      <header className="sticky top-0 z-40 border-b border-[#2b253d] bg-[#161320]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-8 px-6 py-3">
          {/* Zone 1: Gallu Logo + Bass Cours (returns to Opening Screen) */}
          <button
            type="button"
            onClick={() => setActiveView('home')}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap group"
            title="Retour à l'accueil Bass Cours"
          >
            <img
              src={galluMascot}
              alt="Gallu"
              className="h-9 w-9 rounded-lg border border-[#3a3154] object-cover object-[58%_22%] transition-transform group-hover:scale-105"
              referrerPolicy="no-referrer"
            />
            <span className="font-['Outfit'] text-lg font-bold tracking-tight text-white">
              Bass Cours
            </span>
          </button>

          {/* Zone 2: 3 clear destinations */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveView('parcours')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'parcours'
                  ? 'border-[#8a4fd1] text-white'
                  : 'border-transparent text-[#a39bb8] hover:text-white'
              }`}
            >
              Parcours
            </button>

            <button
              type="button"
              onClick={() => setActiveView('library')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'library'
                  ? 'border-[#8a4fd1] text-white'
                  : 'border-transparent text-[#a39bb8] hover:text-white'
              }`}
            >
              Bibliothèque{' '}
              <span className="ml-0.5 font-['JetBrains_Mono'] text-xs text-[#8f86a8] tabular-nums">
                {activeSongsCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveView('practice')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'practice'
                  ? 'border-[#8a4fd1] text-white'
                  : 'border-transparent text-[#a39bb8] hover:text-white'
              }`}
            >
              Lecteur
            </button>
          </nav>

          {/* Zone 3: Unified Importer menu (Local / HAR + Songsterr — no GitHub) */}
          <div ref={importMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setImportMenuOpen((v) => !v)}
              aria-expanded={importMenuOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-2 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7b42b5] whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              Importer
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  importMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {importMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-[#2b253d] bg-[#161320] py-1.5 shadow-xl shadow-black/40"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setImportMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[#1e1a2b]"
                >
                  <Upload className="mt-0.5 h-4 w-4 shrink-0 text-[#c9a7eb]" />
                  <div>
                    <div className="text-xs font-semibold text-white">
                      Fichier(s) local / HAR
                    </div>
                    <div className="text-[11px] text-[#8f86a8]">
                      GP, MusicXML, AlphaTex, JSON
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setImportMenuOpen(false);
                    setHarModalOpen(true);
                  }}
                  className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[#1e1a2b]"
                >
                  <Radio className="mt-0.5 h-4 w-4 shrink-0 text-[#c9a7eb]" />
                  <div>
                    <div className="text-xs font-semibold text-white">
                      Importer Songsterr
                    </div>
                    <div className="text-[11px] text-[#8f86a8]">
                      Coller JSON ou capture réseau HAR
                    </div>
                  </div>
                </button>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              accept=".gp3,.gp4,.gp5,.gpx,.gp,.gp7,.gp8,.musicxml,.xml,.mxl,.capx,.atx,.json,.har,.txt"
              onChange={(e) => {
                void handleLocalFilesChange(e.target.files);
                e.currentTarget.value = '';
              }}
            />
          </div>
        </div>

        {/* Compact single-row mobile navigation */}
        <div className="flex items-center gap-4 overflow-x-auto border-t border-[#2b253d] px-6 py-2 text-xs font-medium md:hidden">
          <button
            type="button"
            onClick={() => setActiveView('parcours')}
            className={`border-b-2 py-0.5 transition-colors whitespace-nowrap ${
              activeView === 'parcours'
                ? 'border-[#8a4fd1] text-white'
                : 'border-transparent text-[#a39bb8]'
            }`}
          >
            Parcours
          </button>
          <button
            type="button"
            onClick={() => setActiveView('library')}
            className={`border-b-2 py-0.5 transition-colors whitespace-nowrap ${
              activeView === 'library'
                ? 'border-[#8a4fd1] text-white'
                : 'border-transparent text-[#a39bb8]'
            }`}
          >
            Bibliothèque {activeSongsCount}
          </button>
          <button
            type="button"
            onClick={() => setActiveView('practice')}
            className={`border-b-2 py-0.5 transition-colors whitespace-nowrap ${
              activeView === 'practice'
                ? 'border-[#8a4fd1] text-white'
                : 'border-transparent text-[#a39bb8]'
            }`}
          >
            Lecteur
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-6 pt-5">
        {/* Opening Screen — Gallu & Bass Cours */}
        {activeView === 'home' && (
          <HomeView
            completedObligatory={homeCompletedObligatory}
            totalObligatory={104}
            measuredTotalSeconds={homeMeasuredSeconds}
            libraryCount={activeSongsCount}
            hasResumeTarget={homeCompletedObligatory < 104}
            onStartParcours={() => {
              setResumeTriggerNonce((n) => n + 1);
              setActiveView('parcours');
            }}
            onOpenLibrary={() => setActiveView('library')}
            onOpenPlayer={() => setActiveView('practice')}
            onOpenTour={() => setTourOpen(true)}
          />
        )}

        {/* Shared Workspace keeping Parcours & the single alphaTab canvas stably mounted */}
        <div
          className={
            isExerciseMode
              ? 'grid grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start'
              : activeView === 'practice'
              ? 'space-y-4'
              : activeView === 'parcours'
              ? 'block'
              : 'hidden'
          }
        >
          {/* Parcours View / Left Exercise Rail (stays mounted for zero loss of state!) */}
          <div className={activeView === 'parcours' ? 'min-w-0' : 'hidden'}>
            <ParcoursView
              isActive={activeView === 'parcours'}
              progress={courseProgress}
              onProgressChange={handleCourseProgressChange}
              activeExercise={activeExercise}
              activeBpm={targetBpm}
              onChangeBpm={handleTargetBpmChange}
              onSelectExercise={(ctx, _playlist, initialBpm) =>
                void handleOpenCourseExercise(ctx, initialBpm)
              }
              onExitExercise={handleExitCourseExercise}
              onOpenCourseHarSong={(songId) => void handleOpenCourseHarSong(songId)}
              openingHarSongId={openingHarSongId}
              timerRunning={timerRunning}
              elapsedSeconds={elapsedSeconds}
              onToggleTimer={handleToggleTimer}
              onResetTimer={handleResetTimer}
              resumeTriggerNonce={resumeTriggerNonce}
            />
          </div>

          {/* Single Shared Score Surface (full song tools in Lecteur, focused exercise tab in Parcours) */}
          <div className={showScoreSurface ? 'min-w-0 space-y-4' : 'hidden'}>
            {activeView === 'practice' && (
              <>
                <section className="flex flex-wrap items-end justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <h1 className="font-['Outfit'] text-2xl font-bold tracking-tight text-white [text-wrap:balance]">
                        {scoreTitle}
                      </h1>
                      {pendingDraft && (
                        <button
                          type="button"
                          onClick={() => setSaveModalOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#663399]/60 bg-[#663399]/20 px-3 py-1 text-xs font-medium text-[#e3d1f7] transition-colors hover:bg-[#663399]/35 whitespace-nowrap"
                        >
                          <FolderPlus className="h-3.5 w-3.5" />
                          Sauvegarder
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#a39bb8]">{scoreSubtitle}</p>
                    {notice && (
                      <p className="mt-2 rounded-lg border border-[#663399]/50 bg-[#663399]/15 px-3 py-1.5 text-xs text-[#e3d1f7]">
                        {notice}
                      </p>
                    )}
                    {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Single source of truth for instrument visibility */}
                    <div
                      className="inline-flex items-center rounded-lg border border-[#2b253d] bg-[#161320] p-1"
                      role="group"
                      aria-label="Mode instrument"
                    >
                      {(
                        [
                          ['bass', 'Basse', tracks.some((t) => configs[t.index]?.role === 'bass')],
                          ['guitar', 'Guitare', tracks.some((t) => configs[t.index]?.role === 'guitar')],
                          ['drums', 'Batterie', tracks.some((t) => configs[t.index]?.role === 'drums')],
                          ['all', 'Complet', tracks.length > 0],
                        ] as const
                      ).map(([modeKey, label, available]) => (
                        <button
                          key={modeKey}
                          type="button"
                          disabled={!available}
                          onClick={() => handleChangePracticeMode(modeKey)}
                          aria-pressed={practiceMode === modeKey}
                          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            practiceMode === modeKey
                              ? 'bg-[#663399] text-white font-semibold'
                              : available
                              ? 'text-[#b8b0cc] hover:text-white'
                              : 'text-[#5c5375] cursor-not-allowed'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowYoutube((v) => !v)}
                      aria-expanded={showYoutube}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        showYoutube
                          ? 'border-red-500/70 bg-red-600/90 text-white'
                          : 'border-[#2b253d] bg-[#161320] text-[#ede9f5] hover:bg-[#1e1a2b]'
                      }`}
                      title="Ouvrir le lecteur vidéo YouTube synchronisé avec la partition"
                    >
                      <Youtube className="h-3.5 w-3.5 text-red-400" />
                      Vidéo{youtubeVideos.length > 0 ? ` (${youtubeVideos.length})` : ''}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowTuner((v) => !v)}
                      aria-expanded={showTuner}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        showTuner
                          ? 'border-[#8a4fd1] bg-[#663399] text-white'
                          : 'border-[#2b253d] bg-[#161320] text-[#ede9f5] hover:bg-[#1e1a2b]'
                      }`}
                    >
                      <Mic className="h-3.5 w-3.5 text-[#c9a7eb]" />
                      Accordeur
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowMixer((v) => !v)}
                      aria-expanded={showMixer}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        showMixer
                          ? 'border-[#8a4fd1] bg-[#663399] text-white'
                          : 'border-[#2b253d] bg-[#161320] text-[#ede9f5] hover:bg-[#1e1a2b]'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Mixeur ({tracks.length})
                    </button>

                    <button
                      type="button"
                      disabled={exportingPdf || tracks.length === 0}
                      onClick={() => void handleExportPdf()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs font-medium text-[#ede9f5] hover:bg-[#1e1a2b] disabled:opacity-40 whitespace-nowrap shrink-0"
                      title="Exporter la partition affichée au format PDF"
                    >
                      {exportingPdf ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#c9a7eb]" />
                      ) : (
                        <FileDown className="h-3.5 w-3.5 text-[#c9a7eb]" />
                      )}
                      {exportingPdf ? 'Export…' : 'PDF'}
                    </button>
                  </div>
                </section>

                {/* Practice HUD (no duplicate BPM strip — single BPM lives in bottom transport) */}
                <PracticeKaraokeHud
                  focusTrack={focusTrack}
                  focusRole={configs[focusTrackIndex]?.role}
                  snapshot={snapshot}
                  baseTempoBpm={baseTempoBpm}
                  targetBpm={targetBpm}
                  onTargetBpmChange={handleTargetBpmChange}
                  metronomeOn={metronomeOn}
                  onToggleMetronome={handleToggleMetronome}
                  metronomeConfig={metronomeConfig}
                  onUpdateMetronomeConfig={handleUpdateMetronomeConfig}
                  onPreviewMetronomeClick={(kind) =>
                    playMetronomeClick(metronomeConfigRef.current, kind ?? 'downbeat')
                  }
                  countInOn={countInOn}
                  onToggleCountIn={handleToggleCountIn}
                  isLooping={isLooping}
                  hasRange={hasRange}
                  onToggleLoop={handleToggleLoop}
                  onLoopCurrentBar={handleLoopCurrentBar}
                  onClearLoop={handleClearLoop}
                  speedTrainer={speedTrainer}
                  onToggleSpeedTrainer={handleToggleSpeedTrainer}
                  onUpdateSpeedTrainer={handleUpdateSpeedTrainer}
                  onResetSpeedTrainer={handleResetSpeedTrainer}
                  showFretboard={showFretboard}
                  onToggleFretboard={() => setShowFretboard((v) => !v)}
                  liveMatchStatus={liveMatchStatus}
                  onPreviewMidi={handlePreviewMidi}
                />

                <BassTunerStrip
                  open={showTuner}
                  expectedNote={
                    snapshot.beat && !snapshot.beat.isRest ? snapshot.beat.notes[0] ?? null : null
                  }
                  isRest={Boolean(snapshot.beat?.isRest)}
                  onClose={() => setShowTuner(false)}
                  onLiveMatchChange={handleLiveMatchChange}
                />

                <YouTubeSyncPanel
                  open={showYoutube}
                  isOnline={isOnline}
                  songTitle={scoreTitle}
                  songArtist={scoreSubtitle.split(' · ')[0] || ''}
                  videos={youtubeVideos}
                  selectedVideoId={selectedYoutubeVideoId}
                  offsetSec={youtubeOffsetSec}
                  tabCurrentMs={snapshot.currentMs}
                  isTabPlaying={isPlaying}
                  playbackSpeed={targetBpm / Math.max(1, baseTempoBpm)}
                  synthMutedForYoutube={synthMutedForYoutube}
                  onSelectVideo={(videoId) => {
                    setSelectedYoutubeVideoId(videoId);
                    if (activeLibrarySongId) {
                      const target = librarySongsRef.current.find((s) => s.id === activeLibrarySongId);
                      if (target) {
                        const updated: LibrarySong = { ...target, selectedYoutubeVideoId: videoId };
                        void saveLibrarySong(updated);
                        setLibrarySongs((prev) =>
                          prev.map((item) => (item.id === target.id ? updated : item))
                        );
                      }
                    }
                  }}
                  onAddCustomVideo={(video) => {
                    setYoutubeVideos((prev) =>
                      prev.some((v) => v.videoId === video.videoId) ? prev : [...prev, video]
                    );
                    setSelectedYoutubeVideoId(video.videoId);
                    if (activeLibrarySongId) {
                      const target = librarySongsRef.current.find((s) => s.id === activeLibrarySongId);
                      if (target) {
                        const currentVids = extractYoutubeVideosFromSong(target);
                        const nextVids = currentVids.some((v) => v.videoId === video.videoId)
                          ? currentVids
                          : [...currentVids, video];
                        const updated: LibrarySong = {
                          ...target,
                          youtubeVideos: nextVids,
                          selectedYoutubeVideoId: video.videoId,
                        };
                        void saveLibrarySong(updated);
                        setLibrarySongs((prev) =>
                          prev.map((item) => (item.id === target.id ? updated : item))
                        );
                      }
                    }
                  }}
                  onOffsetChange={setYoutubeOffsetSec}
                  onToggleMuteSynth={() => {
                    const nextMuted = !synthMutedForYoutube;
                    setSynthMutedForYoutube(nextMuted);
                    if (apiRef.current) {
                      apiRef.current.masterVolume = nextMuted ? 0 : masterVolume;
                    }
                  }}
                  onClose={() => setShowYoutube(false)}
                />

                <GalluTip
                  compact
                  pose={isPlaying ? 'play' : 'coach'}
                  title={
                    isPlaying
                      ? `Gallu joue « ${scoreTitle} » avec toi`
                      : 'Gallu · Prêt pour ce morceau ?'
                  }
                  message={
                    youtubeVideos.length > 0 && !showYoutube
                      ? `Ce morceau a ${youtubeVideos.length} vidéo(s) YouTube dispo : clique sur « Vidéo » pour jouer synchronisé avec l’original !`
                      : isPlaying
                      ? 'Garde les épaules relâchées et écoute la grosse caisse : la régularité vaut toujours mieux que la vitesse.'
                      : 'Active le décompte ou ralentis à 75 % sur le passage dur, puis remonte par paliers de 5 BPM.'
                  }
                />
              </>
            )}

            {/* Score canvas container (always in this exact DOM node — zero alphaTab detaches!) */}
            <section
              className={
                showScoreSurface && showMixer
                  ? 'grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start'
                  : 'block'
              }
            >
              <div className="overflow-hidden rounded-xl border border-[#2b253d] bg-[#161320]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] px-4 py-2.5">
                  <div className="flex items-center gap-2 text-xs text-[#c6bed8]">
                    <Music2 className="h-4 w-4 text-[#c9a7eb]" />
                    <span className="font-semibold text-white">
                      {isExerciseMode
                        ? 'Tablature interactive de l’exercice'
                        : practiceMode === 'guitar'
                        ? 'Tablature & Partition Guitare'
                        : practiceMode === 'drums'
                        ? 'Partition Batterie (5 lignes)'
                        : practiceMode === 'all'
                        ? 'Partition Complète'
                        : 'Tablature & Partition Basse'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isExerciseMode && (
                      <>
                        <button
                          type="button"
                          onClick={handleToggleMetronome}
                          aria-pressed={metronomeOn}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                            metronomeOn
                              ? 'border-[#8a4fd1] bg-[#663399]/30 text-[#e3d1f7]'
                              : 'border-[#2b253d] bg-[#0d0b12]/70 text-[#a39bb8] hover:text-white'
                          }`}
                        >
                          <Volume2 className="h-3 w-3" />
                          Clic
                        </button>
                        <button
                          type="button"
                          onClick={handleToggleCountIn}
                          aria-pressed={countInOn}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                            countInOn
                              ? 'border-[#8a4fd1] bg-[#663399]/30 text-[#e3d1f7]'
                              : 'border-[#2b253d] bg-[#0d0b12]/70 text-[#a39bb8] hover:text-white'
                          }`}
                        >
                          <Timer className="h-3 w-3" />
                          Décompte
                        </button>
                        <button
                          type="button"
                          onClick={handleToggleLoop}
                          aria-pressed={isLooping}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                            isLooping
                              ? 'border-[#8a4fd1] bg-[#663399]/30 text-[#e3d1f7]'
                              : 'border-[#2b253d] bg-[#0d0b12]/70 text-[#a39bb8] hover:text-white'
                          }`}
                          title="Répéter ces mesures en boucle pour s’entraîner"
                        >
                          <Repeat className="h-3 w-3" />
                          Boucle
                        </button>
                        {tracks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setShowMixer((v) => !v)}
                            aria-pressed={showMixer}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                              showMixer
                                ? 'border-[#e3c28d]/70 bg-[#e3c28d]/20 text-[#f3dec0]'
                                : 'border-[#2b253d] bg-[#0d0b12]/70 text-[#e3c28d] hover:text-white'
                            }`}
                            title="Activer ou couper les autres instruments (batterie, guitare, claviers, chant)"
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                            Instruments ({tracks.length})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowTuner((v) => !v)}
                          aria-pressed={showTuner}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                            showTuner
                              ? 'border-[#8a4fd1] bg-[#663399]/30 text-[#e3d1f7]'
                              : 'border-[#2b253d] bg-[#0d0b12]/70 text-[#a39bb8] hover:text-white'
                          }`}
                        >
                          <Mic className="h-3 w-3" />
                          Accordeur
                        </button>
                      </>
                    )}

                    <div className="flex items-center gap-1 rounded-md border border-[#2b253d] bg-[#0d0b12]/70 p-0.5 font-mono text-[11px]">
                      {[0.85, 1, 1.25].map((z) => (
                        <button
                          key={z}
                          type="button"
                          onClick={() => handleScoreZoomChange(z)}
                          className={`rounded px-2 py-0.5 tabular-nums transition-colors ${
                            scoreZoom === z
                              ? 'bg-[#663399] text-white font-semibold'
                              : 'text-[#8f86a8] hover:text-white'
                          }`}
                          title={`Zoom partition ${Math.round(z * 100)}%`}
                        >
                          {Math.round(z * 100)}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {isExerciseMode && showTuner && (
                  <div className="border-b border-[#2b253d] bg-[#0d0b12] p-3">
                    <BassTunerStrip
                      open={showTuner}
                      expectedNote={
                        snapshot.beat && !snapshot.beat.isRest ? snapshot.beat.notes[0] ?? null : null
                      }
                      isRest={Boolean(snapshot.beat?.isRest)}
                      onClose={() => setShowTuner(false)}
                      onLiveMatchChange={handleLiveMatchChange}
                    />
                  </div>
                )}

                <div
                  ref={scoreHostRef}
                  className={`relative overflow-auto bg-[#faf9fc] p-3 text-[#14111b] ${
                    isExerciseMode
                      ? 'h-[62vh] min-h-[380px] max-h-[720px]'
                      : 'h-[60vh] min-h-[440px] max-h-[820px]'
                  }`}
                >
                  <div ref={alphaTabHostRef} className="at-wrap" />
                  {loadingSongLabel && (
                    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-[#161320]/90 backdrop-blur-[2px]">
                      <GalluAvatar size="lg" pose="play" />
                      <div className="flex items-center gap-2 text-sm font-semibold text-white">
                        <Loader2 className="h-4 w-4 animate-spin text-[#c9a7eb]" />
                        Chargement de {loadingSongLabel}…
                      </div>
                    </div>
                  )}
                  {countingIn && (
                    <div
                      className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-[#120e1c]/70 backdrop-blur-[2px]"
                      role="status"
                      aria-live="polite"
                    >
                      <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#4a3f66] bg-[#161320]/95 px-8 py-6 text-center shadow-2xl">
                        <GalluAvatar size="lg" pose="play" />
                        <div className="text-xs font-medium text-[#c9a7eb]">
                          Décompte · {targetBpm} BPM
                        </div>
                        <div className="font-['Outfit'] text-6xl font-bold leading-none text-white tabular-nums">
                          {Math.max(1, Math.min(snapshot.beatsPerBar || 4, snapshot.beatInBar + 1))}
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          {Array.from({ length: Math.max(1, snapshot.beatsPerBar || 4) }).map(
                            (_, bi) => (
                              <span
                                key={bi}
                                className={`h-2.5 w-8 rounded-full transition-colors ${
                                  bi <= snapshot.beatInBar ? 'bg-[#8a4fd1]' : 'bg-[#2b253d]'
                                }`}
                              />
                            )
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={cancelActiveCountIn}
                          className="mt-1 rounded-lg border border-[#3a3154] px-3 py-1 text-[11px] font-medium text-[#cfc8df] hover:bg-[#1e1a2b] hover:text-white"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {showScoreSurface && showMixer && (
                <TrackMixerPanel
                  tracks={tracks}
                  configs={configs}
                  visibleTrackIndexes={visibleTrackIndexes}
                  focusTrackIndex={focusTrackIndex}
                  masterVolume={masterVolume}
                  masteringPreset={masteringPreset}
                  onMasteringPresetChange={handleMasteringPresetChange}
                  onMasterVolumeChange={handleMasterVolumeChange}
                  onToggleTrackVisible={handleToggleTrackVisible}
                  onSelectFocusTrack={handleSelectFocusTrack}
                  onUpdateTrackConfig={handleUpdateTrackConfig}
                  onClose={() => setShowMixer(false)}
                />
              )}
            </section>
          </div>
        </div>

        {/* View 2: Persistent Folder / Style / Artist Library Browser */}
        {activeView === 'library' && (
          <LibraryBrowserView
            folders={folders}
            songs={librarySongs}
            activeLibrarySongId={activeLibrarySongId}
            onPlaySong={(song) => void playLibrarySong(song)}
            onCreateFolder={async (name) => {
              const folder: LibraryFolder = {
                id: `folder-${Date.now()}`,
                name,
                createdAt: Date.now(),
              };
              await saveLibraryFolder(folder);
              setFolders((prev) => [...prev, folder]);
            }}
            onDeleteFolder={async (folderId) => {
              await deleteLibraryFolder(folderId);
              setFolders((prev) => prev.filter((f) => f.id !== folderId));
            }}
            onToggleFavorite={async (songId) => {
              const target = librarySongs.find((s) => s.id === songId);
              if (!target) return;
              const updated: LibrarySong = { ...target, favorite: !target.favorite };
              await saveLibrarySong(updated);
              setLibrarySongs((prev) => prev.map((s) => (s.id === songId ? updated : s)));
            }}
            onUpdateSongMeta={async (songId, patch) => {
              const target = librarySongs.find((s) => s.id === songId);
              if (!target) return;
              const updated: LibrarySong = { ...target, ...patch };
              await saveLibrarySong(updated);
              setLibrarySongs((prev) => prev.map((s) => (s.id === songId ? updated : s)));
            }}
            onDeleteSong={async (songId) => {
              const target = librarySongsRef.current.find((s) => s.id === songId);
              if (!target) return;
              const trashed: LibrarySong = { ...target, deletedAt: Date.now() };
              await saveLibrarySong(trashed);
              setLibrarySongs((prev) => {
                const next = prev.map((s) => (s.id === songId ? trashed : s));
                librarySongsRef.current = next;
                return next;
              });
              if (activeLibrarySongId === songId) {
                setActiveLibrarySongId(null);
              }
              setNotice(`« ${target.title} » déplacé dans la corbeille.`);
            }}
            onRestoreSong={async (songId) => {
              const target = librarySongsRef.current.find((s) => s.id === songId);
              if (!target) return;
              const restored: LibrarySong = { ...target, deletedAt: undefined };
              await saveLibrarySong(restored);
              setLibrarySongs((prev) => {
                const next = prev.map((s) => (s.id === songId ? restored : s));
                librarySongsRef.current = next;
                return next;
              });
              setNotice(`« ${target.title} » restauré dans la bibliothèque.`);
            }}
            onPermanentDeleteSong={async (songId) => {
              await deleteLibrarySong(songId);
              setLibrarySongs((prev) => {
                const next = prev.filter((s) => s.id !== songId);
                librarySongsRef.current = next;
                return next;
              });
            }}
            onEmptyTrash={async () => {
              const ids = librarySongsRef.current.filter((s) => s.deletedAt).map((s) => s.id);
              await deleteLibrarySongsBatch(ids);
              setLibrarySongs((prev) => {
                const next = prev.filter((s) => !s.deletedAt);
                librarySongsRef.current = next;
                return next;
              });
            }}
            onImportBackupJson={async (rawText) => {
              const backup = parseLibraryBackupJson(rawText);
              const existingFolderIds = new Set(folders.map((f) => f.id));
              const newFolders = backup.folders.filter((f) => !existingFolderIds.has(f.id));

              const currentSongs = [...librarySongsRef.current];
              const newSongs: LibrarySong[] = [];
              for (const s of backup.songs) {
                if (currentSongs.some((ex) => ex.id === s.id)) continue;
                const dup = findDuplicateSong(currentSongs, {
                  title: s.title,
                  artist: s.artist,
                  songsterrSongId: s.songsterrSongId,
                  payload: s.payload,
                });
                if (dup) continue;
                newSongs.push(s);
                currentSongs.push(s);
              }

              await saveLibraryBatch(newFolders, newSongs);
              if (newFolders.length > 0) {
                setFolders((prev) => [...prev, ...newFolders].sort((a, b) => a.createdAt - b.createdAt));
              }
              if (newSongs.length > 0) {
                setLibrarySongs((prev) => {
                  const next = [...newSongs, ...prev].sort((a, b) => b.createdAt - a.createdAt);
                  librarySongsRef.current = next;
                  return next;
                });
              }
              setNotice(
                `Sauvegarde restaurée : ${newFolders.length} nouveau(x) dossier(s), ${newSongs.length} nouveau(x) morceau(x).`
              );
            }}
            batchReport={batchReport}
            onDismissBatchReport={() => setBatchReport(null)}
            onOpenHarModal={() => setHarModalOpen(true)}
            onImportCoursePack={() => void handleImportCourseHarPack()}
            importingCoursePack={importingCoursePack}
          />
        )}
      </main>

      {/* Single Bottom Transport Dock with the single source of truth for BPM */}
      {showScoreSurface && (
        <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-[#2b253d] bg-[#161320]/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-6 py-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  cancelActiveCountIn();
                  lastMetronomeSlotRef.current = null;
                  apiRef.current?.stop();
                  setIsPlaying(false);
                }}
                disabled={!playerReady || !soundFontReady || tracks.length === 0}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[#2b253d] bg-[#1e1a2b] text-[#ede9f5] transition-colors hover:bg-[#2b253d] disabled:opacity-40"
                title="Arrêter et revenir au début"
                aria-label="Stop"
              >
                <Square className="h-4 w-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={handleTogglePlayPause}
                disabled={!playerReady || !soundFontReady || tracks.length === 0}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[#663399] text-white transition-colors hover:bg-[#7b42b5] disabled:opacity-40"
                title={countingIn ? 'Annuler le décompte' : isPlaying ? 'Pause' : 'Lecture'}
                aria-label={countingIn ? 'Annuler le décompte' : isPlaying ? 'Pause' : 'Lecture'}
              >
                {isPlaying || countingIn ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current ml-0.5" />
                )}
              </button>

              <div className="flex items-center gap-2 text-xs text-[#b8b0cc]">
                {snapshot.totalBars > 0 && (
                  <span className="font-['JetBrains_Mono'] text-white tabular-nums">
                    Mes. {snapshot.barIndex + 1}/{snapshot.totalBars}
                  </span>
                )}
                {snapshot.totalBars > 0 && <span aria-hidden="true">·</span>}
                <span>
                  {countingIn
                    ? 'Décompte…'
                    : !soundFontReady
                    ? soundFontProgress !== null
                      ? `Chargement audio… ${soundFontProgress}%`
                      : 'Chargement audio…'
                    : !playerReady
                    ? 'Préparation…'
                    : 'Prêt'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">

              <div className="flex items-center gap-1.5 text-xs text-[#a39bb8]">
                <button
                  type="button"
                  onClick={() => handleTargetBpmChange(Math.max(30, targetBpm - 5))}
                  className="rounded border border-[#2b253d] bg-[#1e1a2b] px-2 py-1 font-mono text-[11px] text-[#d6cfe6] hover:text-white"
                  aria-label="Réduire de 5 BPM"
                >
                  -5
                </button>
                <input
                  type="range"
                  min={30}
                  max={240}
                  step={1}
                  value={targetBpm}
                  onChange={(e) => handleTargetBpmChange(Number(e.target.value))}
                  className="hidden sm:block w-28 cursor-pointer accent-[#663399]"
                  aria-label="Tempo en battements par minute"
                />
                <button
                  type="button"
                  onClick={() => handleTargetBpmChange(Math.min(240, targetBpm + 5))}
                  className="rounded border border-[#2b253d] bg-[#1e1a2b] px-2 py-1 font-mono text-[11px] text-[#d6cfe6] hover:text-white"
                  aria-label="Augmenter de 5 BPM"
                >
                  +5
                </button>
                <span className="w-16 text-right font-mono font-semibold text-white tabular-nums">
                  {targetBpm} BPM
                </span>
              </div>
            </div>
          </div>
        </footer>
      )}

      {/* Songsterr HAR Traffic Capture & Converter Modal */}
      <SongsterrHarModal
        open={harModalOpen}
        folders={folders}
        existingSongs={librarySongs}
        onClose={() => setHarModalOpen(false)}
        onPlayExistingSong={(song) => void playLibrarySong(song)}
        onSaveToLibrary={async (songData, newFolderName) => {
          const saved = await handleSaveSongToLibrary(songData, newFolderName);
          lastSavedSongIdRef.current = saved.id;
          setActiveLibrarySongId(saved.id);
          setPendingDraft(null);
          return saved;
        }}
        onPlayConverted={async ({ title, musicXml, fileName }) => {
          const bytes = new TextEncoder().encode(musicXml);
          await loadScoreFromBytes(fileName, bytes, title, {
            source: 'har',
            librarySongId: lastSavedSongIdRef.current,
          });
          setActiveView('practice');
        }}
      />

      {/* Save Currently Loaded Score into Folder Modal */}
      {pendingDraft && (
        <SaveToLibraryModal
          open={saveModalOpen}
          folders={folders}
          defaultTitle={pendingDraft.title}
          defaultArtist={pendingDraft.artist}
          defaultTempoBpm={pendingDraft.tempoBpm}
          onClose={() => setSaveModalOpen(false)}
          onConfirm={async ({ title, artist, style, difficulty, folderId, newFolderName }) => {
            const saved = await handleSaveSongToLibrary(
              {
                title,
                artist,
                style,
                folderId,
                difficulty,
                mastery: 'nouveau',
                favorite: false,
                tempoBpm: pendingDraft.tempoBpm,
                tuningLabel: pendingDraft.tuningLabel,
                measureCount: pendingDraft.measureCount,
                trackCount: pendingDraft.trackCount,
                hasBassTrack: pendingDraft.hasBassTrack,
                source: pendingDraft.source,
                fileFormat: pendingDraft.fileFormat,
                fileName: pendingDraft.fileName,
                songsterrSongId: pendingDraft.songsterrSongId,
                payload: pendingDraft.payload,
                songsterrJsonPayload: pendingDraft.songsterrJsonPayload,
              },
              newFolderName
            );
            setActiveLibrarySongId(saved.id);
            setPendingDraft(null);
            setScoreTitle(title);
          }}
        />
      )}
      {/* Gallu Tool Presentation Modal */}
      <GalluTourModal
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        onNavigate={(view) => {
          setActiveView(view);
        }}
      />
    </div>
  );
}
