import * as alphaTab from '@coderline/alphatab';
import {
  FileDown,
  FolderOpen,
  FolderPlus,
  Library,
  Loader2,
  Mic,
  Music2,
  Pause,
  Play,
  Radio,
  SlidersHorizontal,
  Square,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BassTunerStrip, LiveNoteMatchStatus } from './components/BassTunerStrip';
import { GitHubRepoModal } from './components/GitHubRepoModal';
import { LibraryBrowserView } from './components/LibraryBrowserView';
import {
  ActiveBeatSnapshot,
  PracticeKaraokeHud,
  SpeedTrainerConfig,
} from './components/PracticeKaraokeHud';
import { SaveToLibraryModal } from './components/SaveToLibraryModal';
import { SongsterrHarModal } from './components/SongsterrHarModal';
import { TrackMixerPanel } from './components/TrackMixerPanel';
import {
  installAudioMasteringHook,
  MasteringPreset,
  setMasteringPreset,
} from './lib/audioMastering';
import {
  ClickKind,
  loadMetronomeConfig,
  MetronomeConfig,
  playMetronomeClick,
  saveMetronomeConfig,
} from './lib/customMetronome';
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
  findDuplicateSong,
  initializeAndLoadLibrary,
  LibraryFolder,
  LibrarySong,
  saveLibraryFolder,
  saveLibrarySong,
  SongContentFormat,
  SongSourceType,
  uint8ToBase64,
} from './lib/libraryStore';
import { exportScoreToPdf } from './lib/pdfExporter';
import { formatTuningLabel, parseSongsterrHar } from './lib/songsterrHarParser';
import { songsterrJsonToMusicXml } from './lib/songsterrJson';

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

function findMasterBarForTick(
  score: alphaTab.model.Score,
  tick: number
): {
  barIndex: number;
  beatInBar: number;
  beatsPerBar: number;
} {
  const masterBars = score.masterBars;
  if (!masterBars.length) {
    return { barIndex: 0, beatInBar: 0, beatsPerBar: 4 };
  }

  let low = 0;
  let high = masterBars.length - 1;
  let foundIdx = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (masterBars[mid].start <= tick) {
      foundIdx = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const mb = masterBars[foundIdx];
  const beatsPerBar = Math.max(1, mb.timeSignatureNumerator || 4);
  const ticksPerBeat = (960 * 4) / Math.max(1, mb.timeSignatureDenominator || 4);
  const offset = Math.max(0, tick - mb.start);
  const beatInBar = Math.min(beatsPerBar - 1, Math.floor(offset / ticksPerBeat));

  return {
    barIndex: foundIdx,
    beatInBar,
    beatsPerBar,
  };
}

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

  const [activeView, setActiveView] = useState<'practice' | 'library'>('practice');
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

  const [githubModalOpen, setGithubModalOpen] = useState(false);
  const [harModalOpen, setHarModalOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);

  const baseTempoBpmRef = useRef(baseTempoBpm);
  const targetBpmRef = useRef(targetBpm);
  const speedTrainerRef = useRef(speedTrainer);
  const practiceModeRef = useRef(practiceMode);
  const metronomeOnRef = useRef(metronomeOn);
  const metronomeConfigRef = useRef(metronomeConfig);
  const lastMetronomeSlotRef = useRef<string | null>(null);
  const countInTimersRef = useRef<number[]>([]);
  const prevLoopTickRef = useRef<number | null>(null);
  const lastManualSeekAtRef = useRef<number>(0);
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
      api.renderScore(rawScore, visible);
      return rawScore;
    },
    []
  );

  const loadScoreFromBytes = useCallback(
    async (
      fileName: string,
      bytes: Uint8Array,
      sourceHint?: string,
      options?: {
        source?: SongSourceType;
        librarySongId?: string | null;
        songsterrSongId?: number;
      }
    ) => {
      const api = apiRef.current;
      if (!api) return;
      setError('');
      setNotice('');

      try {
        const lower = fileName.toLowerCase();
        let parsedScore: alphaTab.model.Score;
        let fileFormat: SongContentFormat = 'binary-base64';
        let payload = '';
        let songsterrJsonPayload: string | undefined;
        let detectedSongsterrId = options?.songsterrSongId;

        if (lower.endsWith('.har') || lower.endsWith('.txt')) {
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
        await loadScoreFromBytes(fileName, bytes, song.title, {
          source: song.source,
          librarySongId: song.id,
          songsterrSongId: song.songsterrSongId,
        });
        setActiveView('practice');

        const updated: LibrarySong = { ...song, lastPlayedAt: Date.now() };
        await saveLibrarySong(updated);
        setLibrarySongs((prev) => prev.map((item) => (item.id === song.id ? updated : item)));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [loadScoreFromBytes]
  );

  // Boot alphaTab with single studio SoundFont3 (BassCours_Studio.sf3) + IndexedDB library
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
    settings.player.soundFont = `${import.meta.env.BASE_URL}soundfont/BassCours_Studio.sf3`;
    settings.player.scrollElement = scoreHostRef.current;
    settings.player.enableCursor = true;
    settings.player.enableAnimatedBeatCursor = true;
    settings.player.enableElementHighlighting = true;
    settings.player.scrollMode = alphaTab.ScrollMode.Continuous;
    settings.player.positionUpdateIntervalInMilliseconds = 0;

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
      setSnapshot((prev) => ({
        ...prev,
        barIndex: barInfo.barIndex,
        totalBars: score.masterBars.length,
        beatInBar: barInfo.beatInBar,
        beatsPerBar: barInfo.beatsPerBar,
        currentMs: args.currentTime,
        endMs: args.endTime,
        tempoBpm: score.tempo || prev.tempoBpm,
      }));

      // Customizable Web Audio metronome synced with playback ticks & subdivisions
      if (metronomeOnRef.current && api.playerState === alphaTab.synth.PlayerState.Playing) {
        const mb = score.masterBars[barInfo.barIndex];
        if (mb) {
          const ticksPerBeat = (960 * 4) / Math.max(1, mb.timeSignatureDenominator || 4);
          const offsetInBar = Math.max(0, args.currentTick - mb.start);
          const subCount = metronomeConfigRef.current.subdivision;
          const subIndex = Math.min(
            subCount - 1,
            Math.floor((offsetInBar % ticksPerBeat) / (ticksPerBeat / subCount))
          );
          const slotKey = `${barInfo.barIndex}:${barInfo.beatInBar}:${subIndex}`;
          if (slotKey !== lastMetronomeSlotRef.current) {
            lastMetronomeSlotRef.current = slotKey;
            const kind: ClickKind =
              subIndex > 0 ? 'subdivision' : barInfo.beatInBar === 0 ? 'downbeat' : 'beat';
            playMetronomeClick(metronomeConfigRef.current, kind);
          }
        }
      }

      // Progressive BPM Speed Trainer loop wrap detection
      const st = speedTrainerRef.current;
      const range = api.playbackRange;
      if (st.enabled && api.isLooping && range && api.playerState === alphaTab.synth.PlayerState.Playing) {
        const span = Math.max(1, range.endTick - range.startTick);
        const prevTick = prevLoopTickRef.current;
        const recentlySeeked = performance.now() - lastManualSeekAtRef.current < 400;

        if (
          !recentlySeeked &&
          prevTick !== null &&
          prevTick >= range.startTick + span * 0.65 &&
          args.currentTick <= range.startTick + span * 0.35 &&
          args.currentTick < prevTick
        ) {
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
        api.loadSoundFont(`${import.meta.env.BASE_URL}soundfont/sonivox.sf3`, false);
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

        const initialSong =
          loadedSongs.find((s) => s.id === 'builtin-creep-radiohead') ?? loadedSongs[0];
        if (initialSong) {
          const bytes =
            initialSong.fileFormat === 'binary-base64'
              ? base64ToUint8(initialSong.payload)
              : new TextEncoder().encode(initialSong.payload);
          await loadScoreFromBytes(initialSong.fileName, bytes, initialSong.title, {
            source: initialSong.source,
            librarySongId: initialSong.id,
            songsterrSongId: initialSong.songsterrSongId,
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      cancelled = true;
      countInTimersRef.current.forEach((id) => window.clearTimeout(id));
      countInTimersRef.current = [];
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
    const channel = isPercussion ? 9 : 0;
    const program = focusCfg?.program ?? 33;

    const midiFile = new alphaTab.midi.MidiFile();
    midiFile.format = alphaTab.midi.MidiFileFormat.SingleTrackMultiChannel;
    midiFile.division = 960;
    midiFile.addEvent(new alphaTab.midi.TempoChangeEvent(0, 500000));
    if (!isPercussion) {
      midiFile.addEvent(new alphaTab.midi.ProgramChangeEvent(0, 0, channel, program));
    }
    midiFile.addEvent(new alphaTab.midi.ControlChangeEvent(0, 0, channel, 7, 127));
    midiFile.addEvent(new alphaTab.midi.ControlChangeEvent(0, 0, channel, 11, 127));
    midiFile.addEvent(new alphaTab.midi.NoteOnEvent(0, 0, channel, midi, 115));
    midiFile.addEvent(new alphaTab.midi.NoteOffEvent(0, 640, channel, midi, 0));
    api.player.playOneTimeMidiFile(midiFile);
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
    countInTimersRef.current.forEach((id) => window.clearTimeout(id));
    countInTimersRef.current = [];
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
    if (!next) {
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
    const totalBeats = beatsPerBar * metronomeConfigRef.current.countInBars;
    const beatMs = 60000 / Math.max(30, targetBpmRef.current);

    for (let i = 0; i < totalBeats; i++) {
      const timerId = window.setTimeout(() => {
        const beatIdx = i % beatsPerBar;
        const kind: ClickKind = beatIdx === 0 ? 'downbeat' : 'beat';
        playMetronomeClick(metronomeConfigRef.current, kind);
        setSnapshot((prev) => ({ ...prev, beatInBar: beatIdx }));
      }, Math.round(i * beatMs));
      countInTimersRef.current.push(timerId);
    }

    const startId = window.setTimeout(() => {
      setCountingIn(false);
      countInTimersRef.current = [];
      lastMetronomeSlotRef.current = `${snapshot.barIndex}:0:0`;
      api.play();
    }, Math.round(totalBeats * beatMs));
    countInTimersRef.current.push(startId);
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
      if (needsMidiReload) {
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
        api.loadMidiForScore();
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
            if (dup) continue;
            const slug = `${cand.title}-${cand.artist}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
            const saved = await handleSaveSongToLibrary({
              title: cand.title,
              artist: cand.artist,
              style: 'Rock / Alternatif',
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
        if (dup) continue;

        const bassTr = parsed.tracks.find((t) => initialCfgs[t.index]?.role === 'bass');
        const saved = await handleSaveSongToLibrary({
          title,
          artist,
          style: 'Rock / Alternatif',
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
      } catch {
        // Skip invalid individual files in batch import
      }
    }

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

  const focusTrack = tracks[focusTrackIndex] ?? tracks[0] ?? null;

  return (
    <div className="min-h-screen bg-[#0d0b12] text-[#ede9f5] pb-24">
      {/* 60-30-10 Header: Strict 3-zone bass-practice navigation */}
      <header className="border-b border-[#2b253d] bg-[#161320]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-6 px-6 py-3.5">
          {/* Zone 1: Brand Identity */}
          <button
            type="button"
            onClick={() => setActiveView('practice')}
            className="flex items-center gap-2 font-['Outfit'] text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <span>Bass_Cours</span>
            <span aria-hidden="true" className="text-[#5c5375] font-normal">
              ·
            </span>
            <span className="text-xs font-medium text-[#c9a7eb]">
              {practiceMode === 'guitar'
                ? 'Pratique Guitare'
                : practiceMode === 'drums'
                ? 'Pratique Batterie'
                : practiceMode === 'all'
                ? 'Vue Complète'
                : 'Pratique Basse'}
            </span>
          </button>

          {/* Zone 2: Clean 3-tab navigation focused on learning instruments */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveView('practice')}
              className={`inline-flex items-center gap-1.5 border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'practice'
                  ? 'border-[#8a4fd1] text-white'
                  : 'border-transparent text-[#a39bb8] hover:text-white'
              }`}
            >
              <Music2 className="h-3.5 w-3.5 text-[#c9a7eb]" />
              Pratiquer
            </button>

            <button
              type="button"
              onClick={() => setActiveView('library')}
              className={`inline-flex items-center gap-1.5 border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'library'
                  ? 'border-[#8a4fd1] text-white'
                  : 'border-transparent text-[#a39bb8] hover:text-white'
              }`}
            >
              <Library className="h-3.5 w-3.5 text-[#c9a7eb]" />
              Mes Morceaux ({librarySongs.length})
            </button>

            <button
              type="button"
              onClick={() => setHarModalOpen(true)}
              className="inline-flex items-center gap-1.5 border-b-2 border-transparent py-1 text-[#b8b0cc] transition-colors hover:text-[#e3d1f7] whitespace-nowrap shrink-0"
            >
              <Radio className="h-3.5 w-3.5 text-[#c9a7eb]" />
              Importer Songsterr
            </button>
          </nav>

          {/* Zone 3: Single Primary CTA */}
          <div className="flex items-center gap-2.5 shrink-0">
            {pendingDraft ? (
              <button
                type="button"
                onClick={() => setSaveModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7b42b5] whitespace-nowrap shrink-0"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Sauvegarder ce morceau
              </button>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7b42b5] whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" />
                + Fichier(s) / HAR
              </button>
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
      </header>

      <main className="mx-auto max-w-[1600px] px-6 pt-5">
        {/* Mobile navigation */}
        <div className="mb-4 flex flex-wrap items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setActiveView('practice')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              activeView === 'practice'
                ? 'border-[#8a4fd1] bg-[#663399] text-white'
                : 'border-[#2b253d] bg-[#161320] text-[#b8b0cc]'
            }`}
          >
            Pratiquer
          </button>
          <button
            type="button"
            onClick={() => setActiveView('library')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              activeView === 'library'
                ? 'border-[#8a4fd1] bg-[#663399] text-white'
                : 'border-[#2b253d] bg-[#161320] text-[#b8b0cc]'
            }`}
          >
            Mes Morceaux ({librarySongs.length})
          </button>
          <button
            type="button"
            onClick={() => setHarModalOpen(true)}
            className="rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-1.5 text-xs font-medium text-[#ede9f5] whitespace-nowrap"
          >
            Importer Songsterr
          </button>
        </div>

        {/* View 1: Practice View (kept mounted so alphaTab keeps canvas & scroll state) */}
        <div className={activeView === 'practice' ? 'space-y-4' : 'hidden'}>
          <section className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-['Outfit'] text-2xl font-bold tracking-tight text-white [text-wrap:balance]">
                {scoreTitle}
              </h1>
              <p className="mt-1 text-xs text-[#a39bb8]">{scoreSubtitle}</p>
              {notice && (
                <p className="mt-2 rounded-lg border border-[#663399]/60 bg-[#663399]/15 px-3 py-1.5 text-xs text-[#e3d1f7]">
                  {notice}
                </p>
              )}
              {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Sélecteur d'instrument : Basse / Guitare (Tab+Partition) / Batterie / Complet */}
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
                disabled={exportingPdf || tracks.length === 0}
                onClick={() => void handleExportPdf()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#161320] px-3.5 py-2 text-xs font-medium text-[#ede9f5] hover:bg-[#1e1a2b] disabled:opacity-40 whitespace-nowrap shrink-0"
                title="Exporter la partition affichée au format PDF"
              >
                {exportingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#c9a7eb]" />
                ) : (
                  <FileDown className="h-3.5 w-3.5 text-[#c9a7eb]" />
                )}
                {exportingPdf ? 'Export PDF…' : 'Exporter PDF'}
              </button>

              <button
                type="button"
                onClick={() => setShowTuner((v) => !v)}
                aria-expanded={showTuner}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showTuner
                    ? 'border-[#8a4fd1] bg-[#663399] text-white'
                    : 'border-[#2b253d] bg-[#161320] text-[#ede9f5] hover:bg-[#1e1a2b]'
                }`}
              >
                <Mic className="h-3.5 w-3.5 text-[#c9a7eb]" />
                Accordeur / Micro
              </button>

              <button
                type="button"
                onClick={() => setShowMixer((v) => !v)}
                aria-expanded={showMixer}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
                onClick={() => setActiveView('library')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#161320] px-3.5 py-2 text-xs font-medium text-[#ede9f5] hover:bg-[#1e1a2b] whitespace-nowrap shrink-0"
              >
                <FolderOpen className="h-3.5 w-3.5 text-[#c9a7eb]" />
                Changer de morceau
              </button>
            </div>
          </section>

          {/* Practice HUD: Bass / Guitar Fretboard / Drum Kit + Customizable Metronome */}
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

          {/* Collapsible Bass Tuner & Live Note Detector Strip */}
          <BassTunerStrip
            open={showTuner}
            expectedNote={snapshot.beat && !snapshot.beat.isRest ? snapshot.beat.notes[0] ?? null : null}
            isRest={Boolean(snapshot.beat?.isRest)}
            onClose={() => setShowTuner(false)}
            onLiveMatchChange={handleLiveMatchChange}
          />

          {/* Full-width Score / Tablature (with optional collapsible Mixer drawer) */}
          <section
            className={
              showMixer
                ? 'grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start'
                : 'block'
            }
          >
            <div className="overflow-hidden rounded-xl border border-[#2b253d] bg-[#161320]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs text-[#c6bed8]">
                  <Music2 className="h-4 w-4 text-[#c9a7eb]" />
                  <span className="font-semibold text-white">
                    {practiceMode === 'guitar'
                      ? 'Tablature & Partition Guitare'
                      : practiceMode === 'drums'
                      ? 'Partition Batterie (5 lignes)'
                      : practiceMode === 'all'
                      ? 'Partition Complète'
                      : 'Tablature & Partition Basse'}
                  </span>
                  <span aria-hidden="true" className="text-[#5c5375]">
                    ·
                  </span>
                  <span className="text-[#8f86a8]">
                    Cliquez sur une note pour y sauter, ou glissez pour boucler une mesure
                  </span>
                </div>

                <div className="flex items-center gap-3">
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
                  <span className="font-mono text-xs text-[#a39bb8] tabular-nums">
                    {visibleTrackIndexes.length} piste(s) affichée(s)
                  </span>
                </div>
              </div>

              <div
                ref={scoreHostRef}
                className="relative h-[60vh] min-h-[440px] max-h-[820px] overflow-auto bg-[#faf9fc] p-3 text-[#14111b]"
              >
                <div ref={alphaTabHostRef} className="at-wrap" />
              </div>
            </div>

            {showMixer && (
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
                onApplyPresetVisibility={handleApplyPresetVisibility}
                onSelectFocusTrack={handleSelectFocusTrack}
                onUpdateTrackConfig={handleUpdateTrackConfig}
                onClose={() => setShowMixer(false)}
              />
            )}
          </section>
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
              await deleteLibrarySong(songId);
              setLibrarySongs((prev) => prev.filter((s) => s.id !== songId));
              if (activeLibrarySongId === songId) {
                setActiveLibrarySongId(null);
              }
            }}
            onOpenHarModal={() => setHarModalOpen(true)}
            onOpenGithubModal={() => setGithubModalOpen(true)}
            onTriggerLocalImport={() => fileInputRef.current?.click()}
          />
        )}
      </main>

      {/* Bottom Transport Dock */}
      <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-[#2b253d] bg-[#161320]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                cancelActiveCountIn();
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

            <span className="text-xs text-[#b8b0cc]">
              {countingIn
                ? 'Décompte en cours…'
                : !soundFontReady
                ? soundFontProgress !== null
                  ? `Chargement des instruments studio… ${soundFontProgress}%`
                  : 'Chargement des instruments studio…'
                : !playerReady
                ? 'Initialisation de la partition…'
                : 'Audio studio SoundFont prêt'}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <label className="hidden sm:flex items-center gap-2 text-xs text-[#a39bb8]">
              <span>Tempo</span>
              <input
                type="range"
                min={30}
                max={240}
                step={1}
                value={targetBpm}
                onChange={(e) => handleTargetBpmChange(Number(e.target.value))}
                className="w-32 cursor-pointer accent-[#663399]"
                aria-label="Tempo en battements par minute"
              />
              <span className="w-16 font-mono text-white tabular-nums">
                {targetBpm} BPM
              </span>
            </label>
          </div>
        </div>
      </footer>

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

      {/* GitHub Public Repository Explorer Modal */}
      <GitHubRepoModal
        open={githubModalOpen}
        onClose={() => setGithubModalOpen(false)}
        onLoadScoreFromGitHub={async (fileName, bytes, sourceLabel) => {
          await loadScoreFromBytes(fileName, bytes, sourceLabel, { source: 'github' });
          setActiveView('practice');
        }}
        onBatchImportFromGitHub={async (items) => {
          const count = await batchImportEntries(items, 'github');
          setNotice(`${count} partition(s) GitHub importée(s) dans votre bibliothèque.`);
          return count;
        }}
      />
    </div>
  );
}
