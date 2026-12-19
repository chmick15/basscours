import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileAudio2,
  FolderPlus,
  Music,
  Play,
  Radio,
  Sparkles,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  findDuplicateSong,
  LibraryFolder,
  LibrarySong,
  SongDifficulty,
  STYLE_PRESETS,
} from '../lib/libraryStore';
import {
  formatTuningLabel,
  generateSongsterrHarRecorderScript,
  ParsedHarSongCandidate,
  parseSongsterrHar,
} from '../lib/songsterrHarParser';
import {
  COURSE_HAR_EXCLUDED_SONG_IDS,
  COURSE_HAR_PACK_PATHS,
} from '../features/pedagogy/courseModel';

interface SongsterrHarModalProps {
  open: boolean;
  folders: LibraryFolder[];
  existingSongs: LibrarySong[];
  initialCandidates?: ParsedHarSongCandidate[] | null;
  initialFileName?: string;
  onClose: () => void;
  onPlayExistingSong: (song: LibrarySong) => void;
  onPlayConverted: (song: {
    title: string;
    artist: string;
    musicXml: string;
    songJsonText: string;
    fileName: string;
    librarySongId?: string | null;
    songsterrSongId?: number;
  }) => Promise<void>;
  onSaveToLibrary: (
    song: Omit<LibrarySong, 'id' | 'createdAt'>,
    newFolderName?: string
  ) => Promise<LibrarySong>;
}

export function SongsterrHarModal({
  open,
  folders,
  existingSongs,
  initialCandidates,
  initialFileName,
  onClose,
  onPlayExistingSong,
  onPlayConverted,
  onSaveToLibrary,
}: SongsterrHarModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'import' | 'recorder'>('import');
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [candidates, setCandidates] = useState<ParsedHarSongCandidate[]>([]);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [selectedIdx, setSelectedIdx] = useState(0);

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [style, setStyle] = useState(STYLE_PRESETS[0]);
  const [difficulty, setDifficulty] = useState<SongDifficulty>('Intermédiaire');
  const [folderId, setFolderId] = useState(folders[0]?.id ?? 'new');
  const [newFolderName, setNewFolderName] = useState('');
  const [copiedScript, setCopiedScript] = useState(false);
  const [busy, setBusy] = useState(false);

  // Hydrate when opened with pre-parsed multi-song HAR candidates from App.tsx
  useEffect(() => {
    if (!open || !initialCandidates || initialCandidates.length === 0) return;
    setActiveTab('import');
    setCandidates(initialCandidates);
    setSelectedIdx(0);
    const first = initialCandidates[0];
    setTitle(first.title);
    setArtist(first.artist);
    setStyle(first.suggestedStyle || STYLE_PRESETS[0]);
    setFolderId(folders[0]?.id ?? 'new');
    setError('');
    setStatusMsg(
      `${initialCandidates.length} morceau(x) Songsterr détecté(s)${
        initialFileName ? ` dans « ${initialFileName} »` : ''
      }. Cochez ceux que vous voulez ajouter à votre bibliothèque.`
    );
    const nextChecked = new Set<string>();
    for (const cand of initialCandidates) {
      const dup = findDuplicateSong(existingSongs, {
        title: cand.title,
        artist: cand.artist,
        songsterrSongId: cand.songId,
        payload: cand.musicXml,
      });
      if (!dup) nextChecked.add(cand.id);
    }
    setCheckedIds(nextChecked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialCandidates, initialFileName]);

  const selected = candidates[selectedIdx] ?? null;

  const duplicateMap = useMemo(() => {
    const map = new Map<string, LibrarySong>();
    for (const cand of candidates) {
      const match = findDuplicateSong(existingSongs, {
        title: cand.id === selected?.id ? title.trim() || cand.title : cand.title,
        artist: cand.id === selected?.id ? artist.trim() || cand.artist : cand.artist,
        songsterrSongId: cand.songId,
        payload: cand.musicXml,
      });
      if (match) map.set(cand.id, match);
    }
    return map;
  }, [candidates, selected, title, artist, existingSongs]);

  const duplicateMatch = selected ? duplicateMap.get(selected.id) : undefined;
  const checkedNewCandidates = useMemo(
    () => candidates.filter((c) => checkedIds.has(c.id) && !duplicateMap.has(c.id)),
    [candidates, checkedIds, duplicateMap]
  );

  if (!open) return null;

  function applyCandidateForm(candidate: ParsedHarSongCandidate) {
    setTitle(candidate.title);
    setArtist(candidate.artist);
    setStyle(candidate.suggestedStyle || STYLE_PRESETS[0]);
    setFolderId(folders[0]?.id ?? 'new');
    setError('');
  }

  function loadCandidatesIntoState(parsed: ParsedHarSongCandidate[], infoText: string) {
    setCandidates(parsed);
    setSelectedIdx(0);
    const nextChecked = new Set<string>();
    for (const cand of parsed) {
      const dup = findDuplicateSong(existingSongs, {
        title: cand.title,
        artist: cand.artist,
        songsterrSongId: cand.songId,
        payload: cand.musicXml,
      });
      if (!dup) nextChecked.add(cand.id);
    }
    setCheckedIds(nextChecked);
    if (parsed[0]) {
      applyCandidateForm(parsed[0]);
      setStatusMsg(infoText);
    }
  }

  async function processHarText(rawText: string, fileName: string) {
    setError('');
    setStatusMsg('');
    try {
      const parsed = parseSongsterrHar(rawText, fileName);
      loadCandidatesIntoState(
        parsed,
        `${parsed.length} morceau(x) Songsterr détecté(s) et converti(s) pour Bass_Cours.`
      );
    } catch (err) {
      setCandidates([]);
      setCheckedIds(new Set());
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleFilesSelect(fileList: FileList | null | undefined) {
    if (!fileList || fileList.length === 0) return;
    if (fileList.length === 1) {
      const file = fileList[0];
      const text = await file.text();
      await processHarText(text, file.name);
      return;
    }

    setError('');
    setStatusMsg('');
    const merged: ParsedHarSongCandidate[] = [];
    const errors: string[] = [];
    for (const file of Array.from(fileList)) {
      try {
        const text = await file.text();
        merged.push(...parseSongsterrHar(text, file.name));
      } catch (err) {
        errors.push(`${file.name} : ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    loadCandidatesIntoState(
      merged,
      `${merged.length} morceau(x) détecté(s) sur ${fileList.length} fichier(s). Cochez ceux à importer puis cliquez sur « Tout ajouter ».`
    );
    if (errors.length > 0) {
      setError(errors.join(' · '));
    }
  }

  async function handleLoadCourseHarPack() {
    setBusy(true);
    setError('');
    try {
      const [res1, res2] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}${COURSE_HAR_PACK_PATHS.pack1}`),
        fetch(`${import.meta.env.BASE_URL}${COURSE_HAR_PACK_PATHS.pack2}`),
      ]);
      if (!res1.ok || !res2.ok) {
        throw new Error(
          `Impossible de charger les packs HAR du cours (${res1.status}/${res2.status}).`
        );
      }
      const [text1, text2] = await Promise.all([res1.text(), res2.text()]);
      const p1 = parseSongsterrHar(text1, 'musique_cours.har');
      const p2 = parseSongsterrHar(text2, 'cours_full.har');
      const seen = new Set<number>();
      const merged: ParsedHarSongCandidate[] = [];
      for (const c of [...p1, ...p2]) {
        if (c.songId !== undefined) {
          if (COURSE_HAR_EXCLUDED_SONG_IDS.has(c.songId) || seen.has(c.songId)) {
            continue;
          }
          seen.add(c.songId);
        }
        merged.push(c);
      }
      loadCandidatesIntoState(
        merged,
        `${merged.length} morceau(x) réels du cours chargés. Cochez ceux à importer puis cliquez sur « Tout ajouter ».`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function downloadFile(content: string, fileName: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  function toggleCandidateCheck(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSaveAndPlay(playNow: boolean) {
    if (!selected) return;
    if (duplicateMatch) {
      if (playNow) {
        onPlayExistingSong(duplicateMatch);
        onClose();
      } else {
        setError(
          `Impossible d'importer deux fois le même morceau : « ${duplicateMatch.title} » est déjà présent.`
        );
      }
      return;
    }

    setBusy(true);
    setError('');
    try {
      const cleanTitle = title.trim() || selected.title;
      const cleanArtist = artist.trim() || selected.artist;
      const songJsonText = JSON.stringify(selected.songJson, null, 2);
      const slug = `${cleanTitle}-${cleanArtist}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');

      const saved = await onSaveToLibrary(
        {
          title: cleanTitle,
          artist: cleanArtist,
          style,
          folderId: folderId === 'new' ? '' : folderId,
          difficulty,
          mastery: 'nouveau',
          favorite: false,
          tempoBpm: selected.tempoBpm,
          tuningLabel: formatTuningLabel(selected.bassTuning),
          measureCount: selected.measureCount,
          trackCount: selected.trackCount,
          hasBassTrack: selected.hasBassTrack,
          source: 'har',
          fileFormat: 'musicxml',
          fileName: `${slug}.musicxml`,
          songsterrSongId: selected.songId,
          tags: selected.tags,
          hasLyrics: selected.hasLyrics,
          youtubeVideos: selected.youtubeVideos,
          selectedYoutubeVideoId: selected.youtubeVideos[0]?.videoId,
          payload: selected.musicXml,
          songsterrJsonPayload: songJsonText,
        },
        folderId === 'new' ? newFolderName.trim() : undefined
      );

      setCheckedIds((prev) => {
        const next = new Set(prev);
        next.delete(selected.id);
        return next;
      });

      if (playNow) {
        await onPlayConverted({
          title: cleanTitle,
          artist: cleanArtist,
          musicXml: selected.musicXml,
          songJsonText,
          fileName: `${slug}.musicxml`,
          librarySongId: saved.id,
          songsterrSongId: selected.songId,
        });
        onClose();
      } else {
        setStatusMsg(`« ${cleanTitle} » sauvegardé dans votre bibliothèque Bass_Cours.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handlePlayCandidateNow(cand: ParsedHarSongCandidate) {
    setBusy(true);
    setError('');
    try {
      const existing = duplicateMap.get(cand.id);
      if (existing) {
        onPlayExistingSong(existing);
        onClose();
        return;
      }
      const slug = `${cand.title}-${cand.artist}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await onPlayConverted({
        title: cand.title,
        artist: cand.artist,
        musicXml: cand.musicXml,
        songJsonText: JSON.stringify(cand.songJson, null, 2),
        fileName: `${slug}.musicxml`,
        songsterrSongId: cand.songId,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleBatchSaveSelected(playFirstAfter: boolean) {
    const targets = checkedNewCandidates.length > 0 ? checkedNewCandidates : candidates;
    if (targets.length === 0) return;
    setBusy(true);
    setError('');
    let savedCount = 0;
    let skippedCount = 0;
    let pendingFolder = folderId === 'new' ? newFolderName.trim() : undefined;
    let resolvedFolderId = folderId === 'new' ? '' : folderId;
    const knownSongs = [...existingSongs];
    let firstSaved: { cand: ParsedHarSongCandidate; saved: LibrarySong } | null = null;

    try {
      for (const cand of targets) {
        const finalTitle = cand.id === selected?.id ? title.trim() || cand.title : cand.title;
        const finalArtist = cand.id === selected?.id ? artist.trim() || cand.artist : cand.artist;
        const dup = findDuplicateSong(knownSongs, {
          title: finalTitle,
          artist: finalArtist,
          songsterrSongId: cand.songId,
          payload: cand.musicXml,
        });
        if (dup) {
          skippedCount++;
          continue;
        }
        const slug = `${finalTitle}-${finalArtist}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const saved = await onSaveToLibrary(
          {
            title: finalTitle,
            artist: finalArtist,
            style: cand.id === selected?.id ? style : cand.suggestedStyle || style,
            folderId: resolvedFolderId,
            difficulty,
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
          },
          pendingFolder
        );
        if (pendingFolder) {
          resolvedFolderId = saved.folderId;
          pendingFolder = undefined;
        }
        knownSongs.push(saved);
        if (!firstSaved) firstSaved = { cand, saved };
        savedCount++;
      }

      setStatusMsg(
        `${savedCount} morceau(x) ajouté(s) à votre bibliothèque${
          skippedCount > 0 ? ` (${skippedCount} doublon(s) ignoré(s))` : ''
        }.`
      );
      setCheckedIds(new Set());

      if (playFirstAfter && firstSaved) {
        const { cand, saved } = firstSaved;
        await onPlayConverted({
          title: saved.title,
          artist: saved.artist,
          musicXml: cand.musicXml,
          songJsonText: JSON.stringify(cand.songJson, null, 2),
          fileName: saved.fileName,
          librarySongId: saved.id,
          songsterrSongId: cand.songId,
        });
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const recorderScript = generateSongsterrHarRecorderScript();

  async function handleCopyScript() {
    try {
      await navigator.clipboard.writeText(recorderScript);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      setError('Copie automatique bloquée par le navigateur : téléchargez le script .user.js.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d0b12]/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Capture HAR Songsterr"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#2b253d] bg-[#161320] text-[#ede9f5] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#2b253d] px-6 py-4">
          <div className="flex items-center gap-3">
            <Radio className="h-5 w-5 text-[#c9a7eb]" />
            <div>
              <h2 className="font-['Outfit'] text-lg font-semibold text-white">
                Importer depuis Songsterr (HAR)
              </h2>
              <p className="text-xs text-[#8f86a8]">
                Détecte tous les morceaux d’un fichier HAR avec leurs paroles, tags et liens YouTube.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#2b253d] p-2 text-[#a39bb8] hover:bg-[#1e1a2b] hover:text-white"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[#2b253d] bg-[#0d0b12]/60 px-6 py-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('import')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'import'
                ? 'bg-[#663399] text-white'
                : 'text-[#a39bb8] hover:bg-[#1e1a2b] hover:text-white'
            }`}
          >
            1. Convertir un fichier HAR / JSON
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('recorder')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'recorder'
                ? 'bg-[#663399] text-white'
                : 'text-[#a39bb8] hover:bg-[#1e1a2b] hover:text-white'
            }`}
          >
            2. Enregistreur sur Songsterr.com
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="rounded-lg border border-red-900/70 bg-red-950/40 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}
          {statusMsg && (
            <div className="rounded-lg border border-[#663399]/60 bg-[#663399]/15 px-4 py-3 text-xs text-[#e3d1f7]">
              {statusMsg}
            </div>
          )}

          {activeTab === 'import' ? (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  void handleFilesSelect(e.dataTransfer.files);
                }}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                  dragOver
                    ? 'border-[#8a4fd1] bg-[#663399]/15'
                    : 'border-[#2b253d] bg-[#0d0b12]/60 hover:border-[#4d426c]'
                }`}
              >
                <Upload className="mb-2 h-6 w-6 text-[#c9a7eb]" />
                <p className="text-sm font-semibold text-white">
                  Glissez votre fichier <span className="font-mono text-[#c9a7eb]">.har</span>,{' '}
                  <span className="font-mono text-[#c9a7eb]">.txt</span> ou{' '}
                  <span className="font-mono text-[#c9a7eb]">.json</span> Songsterr ici
                </p>
                <p className="mt-1 text-xs text-[#8f86a8]">
                  Si le fichier contient plusieurs morceaux, ils seront tous listés pour ajout individuel ou groupé.
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5] whitespace-nowrap shrink-0"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Choisir un ou plusieurs HAR / JSON
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleLoadCourseHarPack()}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-4 py-2 text-xs font-medium text-[#ede9f5] hover:bg-[#2b253d] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                    {busy ? 'Chargement…' : 'Charger les 31 morceaux du cours'}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    accept=".har,.txt,.json"
                    onChange={(e) => {
                      void handleFilesSelect(e.target.files);
                      e.currentTarget.value = '';
                    }}
                  />
                </div>
              </div>

              {selected && (
                <div className="rounded-xl border border-[#2b253d] bg-[#0d0b12]/70 p-5 space-y-4">
                  {candidates.length > 1 && (
                    <div className="space-y-2.5 rounded-lg border border-[#663399]/50 bg-[#161320]/90 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#e3d1f7]">
                            {candidates.length} morceaux détectés dans cet import
                          </p>
                          <p className="text-[11px] text-[#8f86a8]">
                            {checkedNewCandidates.length} sélectionné(s) pour ajout dans votre bibliothèque
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busy || checkedNewCandidates.length === 0}
                            onClick={() => void handleBatchSaveSelected(false)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#8a4fd1]/60 bg-[#663399]/25 px-3 py-1.5 text-xs font-semibold text-[#e3d1f7] hover:bg-[#663399] hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <FolderPlus className="h-3.5 w-3.5" />
                            Ajouter la sélection ({checkedNewCandidates.length})
                          </button>
                          <button
                            type="button"
                            disabled={busy || checkedNewCandidates.length === 0}
                            onClick={() => void handleBatchSaveSelected(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#663399] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7b42b5] disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            Tout ajouter & Pratiquer
                          </button>
                        </div>
                      </div>

                      <div className="divide-y divide-[#2b253d] rounded-lg border border-[#2b253d] bg-[#0d0b12]/70">
                        {candidates.map((cand, idx) => {
                          const dup = duplicateMap.get(cand.id);
                          const isSelected = idx === selectedIdx;
                          const isChecked = checkedIds.has(cand.id) && !dup;
                          return (
                            <div
                              key={cand.id}
                              className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs transition-colors ${
                                isSelected ? 'bg-[#663399]/20' : 'hover:bg-[#1e1a2b]/60'
                              }`}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={Boolean(dup)}
                                  onChange={() => toggleCandidateCheck(cand.id)}
                                  aria-label={`Sélectionner ${cand.title}`}
                                  className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#663399] disabled:opacity-40"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedIdx(idx);
                                    applyCandidateForm(cand);
                                  }}
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-white">{cand.title}</span>
                                    <span className="text-[#a39bb8]">{cand.artist}</span>
                                    {dup && (
                                      <span className="text-[11px] font-medium text-amber-300">
                                        · Déjà présent
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#8f86a8]">
                                    <span className="font-mono">{cand.tempoBpm} BPM</span>
                                    <span>· {cand.measureCount} mes.</span>
                                    <span>· {cand.trackCount} pistes</span>
                                    {cand.hasLyrics && (
                                      <span className="inline-flex items-center gap-1 text-[#c9a7eb]">
                                        <Music className="h-3 w-3" />
                                        Paroles
                                      </span>
                                    )}
                                    {cand.youtubeVideos.length > 0 && (
                                      <span className="inline-flex items-center gap-1 text-red-300">
                                        <Youtube className="h-3 w-3" />
                                        {cand.youtubeVideos.length} vidéo(s)
                                      </span>
                                    )}
                                  </div>
                                </button>
                              </div>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handlePlayCandidateNow(cand)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#2b253d] bg-[#161320] px-2.5 py-1 text-[11px] font-medium text-[#ede9f5] hover:bg-[#663399] hover:text-white whitespace-nowrap shrink-0"
                              >
                                <Play className="h-3 w-3 fill-current" />
                                Lire
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {duplicateMatch && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/50 bg-amber-950/30 px-4 py-3 text-xs text-amber-200">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
                        <span>
                          <strong>Déjà importé :</strong> « {duplicateMatch.title} — {duplicateMatch.artist} » existe déjà dans votre bibliothèque.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onPlayExistingSong(duplicateMatch);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#663399] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7b42b5] whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Ouvrir ce morceau
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] pb-3">
                    <div>
                      <h3 className="font-['Outfit'] text-base font-semibold text-white">
                        {selected.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#8f86a8]">
                        {selected.artist} · {selected.tempoBpm} BPM · {selected.measureCount} mesures ·{' '}
                        {selected.trackCount} pistes ·{' '}
                        {selected.hasBassTrack
                          ? `Basse (${formatTuningLabel(selected.bassTuning)})`
                          : 'Sans piste basse dédiée'}
                        {selected.hasLyrics ? ' · Paroles incluses' : ''}
                        {selected.youtubeVideos.length > 0
                          ? ` · ${selected.youtubeVideos.length} vidéo(s) YouTube`
                          : ''}
                      </p>
                      {selected.tags.length > 0 && (
                        <p className="mt-1 text-[11px] text-[#c9a7eb]">
                          Tags : {selected.tags.slice(0, 6).join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          downloadFile(
                            JSON.stringify(selected.songJson, null, 2),
                            `${selected.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.basscours.json`,
                            'application/json'
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-1.5 text-xs text-[#ede9f5] hover:bg-[#1e1a2b] whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        .basscours.json
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadFile(
                            selected.musicXml,
                            `${selected.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.musicxml`,
                            'application/xml'
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-1.5 text-xs text-[#ede9f5] hover:bg-[#1e1a2b] whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        .musicxml
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {selected.songJson.tracks.map((tr, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs"
                      >
                        <span className="truncate font-medium text-[#ede9f5]">
                          {String(i + 1).padStart(2, '0')} · {tr.name || `Piste ${i + 1}`}
                        </span>
                        <span className="ml-2 shrink-0 font-mono text-[11px] text-[#8f86a8]">
                          {tr.instrument || 'Instrument'}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-3 border-t border-[#2b253d] pt-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-[#8f86a8]">Titre</label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        className="w-full rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[#8f86a8]">Artiste</label>
                      <input
                        type="text"
                        value={artist}
                        onChange={(e) => setArtist(e.target.value)}
                        className="w-full rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[#8f86a8]">Style musical</label>
                      <select
                        value={style}
                        onChange={(e) => setStyle(e.target.value)}
                        className="w-full rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                      >
                        {STYLE_PRESETS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[#8f86a8]">Difficulté basse</label>
                      <select
                        value={difficulty}
                        onChange={(e) => setDifficulty(e.target.value as SongDifficulty)}
                        className="w-full rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                      >
                        <option value="Débutant">Débutant (Pollito)</option>
                        <option value="Intermédiaire">Intermédiaire</option>
                        <option value="Confirmé">Confirmé</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[#8f86a8]">Dossier de sauvegarde</label>
                      <select
                        value={folderId}
                        onChange={(e) => setFolderId(e.target.value)}
                        className="w-full rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                      >
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                        <option value="new">+ Créer un nouveau dossier…</option>
                      </select>
                    </div>
                    {folderId === 'new' && (
                      <div>
                        <label className="mb-1 block text-[11px] text-[#8f86a8]">Nom du nouveau dossier</label>
                        <input
                          type="text"
                          value={newFolderName}
                          onChange={(e) => setNewFolderName(e.target.value)}
                          placeholder="Ex: Setlist Rock"
                          className="w-full rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                        />
                      </div>
                    )}
                  </div>

                  {!duplicateMatch && (
                    <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveAndPlay(false)}
                        className="inline-flex items-center gap-2 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2b253d] disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <FolderPlus className="h-3.5 w-3.5 text-[#c9a7eb]" />
                        Sauvegarder ce morceau
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveAndPlay(true)}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5] disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Sauvegarder & Pratiquer
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#2b253d] bg-[#0d0b12]/70 p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                      Enregistreur Automatique Songsterr (Console ou Tampermonkey)
                    </h3>
                    <p className="mt-1 text-xs text-[#8f86a8]">
                      Capture les flux du morceau directement pendant votre visite sur songsterr.com et génère le fichier HAR prêt pour Bass_Cours.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyScript()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#663399] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5] whitespace-nowrap shrink-0"
                    >
                      {copiedScript ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedScript ? 'Script copié !' : 'Copier l’enregistreur'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(recorderScript, 'basscours-songsterr-recorder.user.js', 'text/javascript')
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3.5 py-2 text-xs font-medium text-[#ede9f5] hover:bg-[#2b253d] whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Télécharger .user.js
                    </button>
                  </div>
                </div>

                <ol className="space-y-1.5 text-xs text-[#c6bed8] list-decimal pl-4">
                  <li>
                    Allez sur <span className="font-mono text-[#c9a7eb]">https://www.songsterr.com/</span> (ou installez le fichier{' '}
                    <span className="font-mono">.user.js</span> dans Tampermonkey).
                  </li>
                  <li>
                    Ouvrez DevTools (<span className="font-mono">F12</span> → Console), collez le script et validez.
                  </li>
                  <li>
                    Ouvrez le morceau voulu puis cliquez sur <span className="font-semibold text-white">Exporter HAR Bass_Cours</span> en bas à droite.
                  </li>
                </ol>

                <pre className="max-h-48 overflow-auto rounded-lg border border-[#2b253d] bg-[#161320] p-3 font-mono text-[11px] leading-relaxed text-[#b8b0cc]">
                  {recorderScript}
                </pre>
              </div>

              <div className="rounded-xl border border-[#2b253d] bg-[#0d0b12]/70 p-5 space-y-2">
                <div className="flex items-center gap-2">
                  <FileAudio2 className="h-4 w-4 text-[#c9a7eb]" />
                  <h3 className="font-['Outfit'] text-sm font-semibold text-white">
                    Export HAR natif Chrome / Brave / Firefox
                  </h3>
                </div>
                <ol className="space-y-1.5 text-xs text-[#c6bed8] list-decimal pl-4">
                  <li>
                    Sur Songsterr, ouvrez <span className="font-mono">F12</span> → onglet <span className="font-semibold text-white">Réseau (Network)</span>.
                  </li>
                  <li>Rechargez la page du morceau puis clic droit → <span className="font-semibold text-white">Save all as HAR with content</span>.</li>
                  <li>Glissez le fichier <span className="font-mono text-[#c9a7eb]">.har</span> dans l’onglet 1.</li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
