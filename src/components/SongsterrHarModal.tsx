import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileAudio2,
  FolderPlus,
  Play,
  Radio,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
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
import { COURSE_HAR_PACK_PATH } from '../features/pedagogy/courseModel';

interface SongsterrHarModalProps {
  open: boolean;
  folders: LibraryFolder[];
  existingSongs: LibrarySong[];
  onClose: () => void;
  onPlayExistingSong: (song: LibrarySong) => void;
  onPlayConverted: (song: {
    title: string;
    artist: string;
    musicXml: string;
    songJsonText: string;
    fileName: string;
  }) => Promise<void>;
  onSaveToLibrary: (
    song: Omit<LibrarySong, 'id' | 'createdAt'>,
    newFolderName?: string
  ) => Promise<void>;
}

export function SongsterrHarModal({
  open,
  folders,
  existingSongs,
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
  const [selectedIdx, setSelectedIdx] = useState(0);

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [style, setStyle] = useState(STYLE_PRESETS[0]);
  const [difficulty, setDifficulty] = useState<SongDifficulty>('Intermédiaire');
  const [folderId, setFolderId] = useState(folders[0]?.id ?? 'new');
  const [newFolderName, setNewFolderName] = useState('');
  const [copiedScript, setCopiedScript] = useState(false);
  const [busy, setBusy] = useState(false);

  const selected = candidates[selectedIdx] ?? null;

  const duplicateMatch = useMemo(() => {
    if (!selected) return undefined;
    return findDuplicateSong(existingSongs, {
      title: title.trim() || selected.title,
      artist: artist.trim() || selected.artist,
      songsterrSongId: selected.songId,
      payload: selected.musicXml,
    });
  }, [selected, title, artist, existingSongs]);

  if (!open) return null;

  function applyCandidateForm(candidate: ParsedHarSongCandidate) {
    setTitle(candidate.title);
    setArtist(candidate.artist);
    setFolderId(folders[0]?.id ?? 'new');
    setError('');
    setStatusMsg('');
  }

  async function processHarText(rawText: string, fileName: string) {
    setError('');
    setStatusMsg('');
    try {
      const parsed = parseSongsterrHar(rawText, fileName);
      setCandidates(parsed);
      setSelectedIdx(0);
      if (parsed[0]) {
        applyCandidateForm(parsed[0]);
        setStatusMsg(`${parsed.length} morceau(x) Songsterr détecté(s) et converti(s) pour Bass_Cours.`);
      }
    } catch (err) {
      setCandidates([]);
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
    setCandidates(merged);
    setSelectedIdx(0);
    if (merged[0]) {
      applyCandidateForm(merged[0]);
      setStatusMsg(
        `${merged.length} morceau(x) détecté(s) sur ${fileList.length} fichier(s). Cliquez sur « Tout importer » pour les ajouter d’un coup.`
      );
    }
    if (errors.length > 0) {
      setError(errors.join(' · '));
    }
  }

  async function handleLoadCourseHarPack() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}${COURSE_HAR_PACK_PATH}`);
      if (!res.ok) {
        throw new Error(`Impossible de charger le pack HAR du cours (${res.status}).`);
      }
      const text = await res.text();
      await processHarText(text, 'musique_cours.har');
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

  async function handleSaveAndPlay(playNow: boolean) {
    if (!selected) return;
    if (duplicateMatch) {
      setError(`Impossible d'importer deux fois le même morceau : « ${duplicateMatch.title} » est déjà présent.`);
      return;
    }

    setBusy(true);
    setError('');
    try {
      const cleanTitle = title.trim() || selected.title;
      const cleanArtist = artist.trim() || selected.artist;
      const songJsonText = JSON.stringify(selected.songJson, null, 2);
      const slug = `${cleanTitle}-${cleanArtist}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');

      await onSaveToLibrary(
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
          payload: selected.musicXml,
          songsterrJsonPayload: songJsonText,
        },
        folderId === 'new' ? newFolderName.trim() : undefined
      );

      if (playNow) {
        await onPlayConverted({
          title: cleanTitle,
          artist: cleanArtist,
          musicXml: selected.musicXml,
          songJsonText,
          fileName: `${slug}.musicxml`,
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

  async function handleBatchSaveAll() {
    if (candidates.length === 0) return;
    setBusy(true);
    setError('');
    let savedCount = 0;
    let skippedCount = 0;
    let pendingFolder = folderId === 'new' ? newFolderName.trim() : undefined;

    try {
      for (const cand of candidates) {
        const dup = findDuplicateSong(existingSongs, {
          title: cand.title,
          artist: cand.artist,
          songsterrSongId: cand.songId,
          payload: cand.musicXml,
        });
        if (dup) {
          skippedCount++;
          continue;
        }
        const slug = `${cand.title}-${cand.artist}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        await onSaveToLibrary(
          {
            title: cand.title,
            artist: cand.artist,
            style,
            folderId: folderId === 'new' ? '' : folderId,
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
            payload: cand.musicXml,
            songsterrJsonPayload: JSON.stringify(cand.songJson, null, 2),
          },
          pendingFolder
        );
        pendingFolder = undefined;
        savedCount++;
      }
      setStatusMsg(
        `${savedCount} morceau(x) importé(s) dans votre bibliothèque${
          skippedCount > 0 ? ` (${skippedCount} doublon(s) ignoré(s))` : ''
        }.`
      );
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
                Enregistrez votre trafic Songsterr en HAR, convertissez-le en partition basse et rangez-le dans vos dossiers.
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
          {statusMsg && !duplicateMatch && (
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
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-7 text-center transition-colors ${
                  dragOver
                    ? 'border-[#8a4fd1] bg-[#663399]/15'
                    : 'border-[#2b253d] bg-[#0d0b12]/60 hover:border-[#4d426c]'
                }`}
              >
                <Upload className="mb-2 h-7 w-7 text-[#c9a7eb]" />
                <p className="text-sm font-semibold text-white">
                  Glissez votre fichier <span className="font-mono text-[#c9a7eb]">.har</span>,{' '}
                  <span className="font-mono text-[#c9a7eb]">.txt</span> ou{' '}
                  <span className="font-mono text-[#c9a7eb]">.json</span> Songsterr ici
                </p>
                <p className="mt-1 text-xs text-[#8f86a8]">
                  Extrait automatiquement la piste basse, l’accordage, les autres instruments et la batterie.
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
                    {busy ? 'Chargement…' : 'Charger les 10 morceaux du cours'}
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
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-medium text-[#c9a7eb]">
                          Morceaux détectés dans l’import ({candidates.length})
                        </label>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleBatchSaveAll()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#663399] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7b42b5] disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <FolderPlus className="h-3.5 w-3.5" />
                          Tout sauvegarder d’un coup ({candidates.length})
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {candidates.map((cand, idx) => (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() => {
                              setSelectedIdx(idx);
                              applyCandidateForm(cand);
                            }}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                              idx === selectedIdx
                                ? 'border-[#8a4fd1] bg-[#663399] text-white'
                                : 'border-[#2b253d] bg-[#161320] text-[#b8b0cc] hover:text-white'
                            }`}
                          >
                            {cand.title} — {cand.artist}
                          </button>
                        ))}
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
                      </p>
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

                  {!duplicateMatch && (
                    <>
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
                              placeholder="Ex: Setlist Red Hot"
                              className="w-full rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveAndPlay(false)}
                          className="inline-flex items-center gap-2 rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2b253d] disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <FolderPlus className="h-3.5 w-3.5 text-[#c9a7eb]" />
                          Sauvegarder dans le dossier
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
                    </>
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
