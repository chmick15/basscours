import {
  AlertCircle,
  ArchiveRestore,
  Disc3,
  Download,
  Folder,
  FolderPlus,
  Loader2,
  Play,
  Radio,
  RotateCcw,
  Save,
  Search,
  Star,
  Trash2,
  User,
  X,
} from 'lucide-react';
import JSZip from 'jszip';
import { useMemo, useRef, useState } from 'react';
import {
  base64ToUint8,
  buildLibraryBackupJson,
  LibraryFolder,
  LibrarySong,
  SongMastery,
} from '../lib/libraryStore';

export interface BatchImportReport {
  sourceLabel: string;
  imported: number;
  duplicates: string[];
  failed: Array<{ fileName: string; reason: string }>;
}

interface LibraryBrowserViewProps {
  folders: LibraryFolder[];
  songs: LibrarySong[];
  activeLibrarySongId: string | null;
  onPlaySong: (song: LibrarySong) => void;
  onCreateFolder: (name: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onToggleFavorite: (songId: string) => Promise<void>;
  onUpdateSongMeta: (
    songId: string,
    patch: Partial<Pick<LibrarySong, 'folderId' | 'mastery' | 'style'>>
  ) => Promise<void>;
  onDeleteSong: (songId: string) => Promise<void>;
  onRestoreSong: (songId: string) => Promise<void>;
  onPermanentDeleteSong: (songId: string) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
  onImportBackupJson: (rawText: string) => Promise<void>;
  batchReport?: BatchImportReport | null;
  onDismissBatchReport?: () => void;
  onOpenHarModal: () => void;
  onImportCoursePack: () => void;
  importingCoursePack?: boolean;
}

type GroupMode = 'folders' | 'style' | 'artist' | 'favorites' | 'trash';

const MASTERY_LABELS: Record<SongMastery, string> = {
  nouveau: 'À découvrir',
  en_cours: 'En travail',
  maitrise: 'Maîtrisé',
};

export function LibraryBrowserView({
  folders,
  songs,
  activeLibrarySongId,
  onPlaySong,
  onCreateFolder,
  onDeleteFolder,
  onToggleFavorite,
  onUpdateSongMeta,
  onDeleteSong,
  onRestoreSong,
  onPermanentDeleteSong,
  onEmptyTrash,
  onImportBackupJson,
  batchReport,
  onDismissBatchReport,
  onOpenHarModal,
  onImportCoursePack,
  importingCoursePack = false,
}: LibraryBrowserViewProps) {
  const [groupMode, setGroupMode] = useState<GroupMode>('folders');
  const [selectedGroupKey, setSelectedGroupKey] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [newFolderInput, setNewFolderInput] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [selectedSongIds, setSelectedSongIds] = useState<Set<string>>(() => new Set());
  const [zipping, setZipping] = useState(false);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const activeSongs = useMemo(() => songs.filter((s) => !s.deletedAt), [songs]);
  const trashedSongs = useMemo(() => songs.filter((s) => Boolean(s.deletedAt)), [songs]);

  const folderNameMap = useMemo(() => {
    const m = new Map<string, string>();
    folders.forEach((f) => m.set(f.id, f.name));
    return m;
  }, [folders]);

  const groupBuckets = useMemo(() => {
    if (groupMode === 'folders') {
      return folders.map((f) => ({
        key: f.id,
        label: f.name,
        count: activeSongs.filter((s) => s.folderId === f.id).length,
        deletable: folders.length > 1,
      }));
    }
    if (groupMode === 'style') {
      const counts = new Map<string, number>();
      activeSongs.forEach((s) => counts.set(s.style, (counts.get(s.style) ?? 0) + 1));
      return [...counts.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([key, count]) => ({ key, label: key, count, deletable: false }));
    }
    if (groupMode === 'artist') {
      const counts = new Map<string, number>();
      activeSongs.forEach((s) => counts.set(s.artist, (counts.get(s.artist) ?? 0) + 1));
      return [...counts.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([key, count]) => ({ key, label: key, count, deletable: false }));
    }
    return [];
  }, [groupMode, folders, activeSongs]);

  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const pool = groupMode === 'trash' ? trashedSongs : activeSongs;
    return pool.filter((song) => {
      if (groupMode === 'favorites' && !song.favorite) return false;
      if (selectedGroupKey !== 'ALL' && groupMode !== 'trash') {
        if (groupMode === 'folders' && song.folderId !== selectedGroupKey) return false;
        if (groupMode === 'style' && song.style !== selectedGroupKey) return false;
        if (groupMode === 'artist' && song.artist !== selectedGroupKey) return false;
      }
      if (!q) return true;
      const folderName = folderNameMap.get(song.folderId) ?? '';
      return (
        song.title.toLowerCase().includes(q) ||
        song.artist.toLowerCase().includes(q) ||
        song.style.toLowerCase().includes(q) ||
        folderName.toLowerCase().includes(q)
      );
    });
  }, [activeSongs, trashedSongs, groupMode, selectedGroupKey, searchQuery, folderNameMap]);

  async function handleCreateFolderSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newFolderInput.trim();
    if (!trimmed) return;
    setCreatingFolder(true);
    try {
      await onCreateFolder(trimmed);
      setNewFolderInput('');
    } finally {
      setCreatingFolder(false);
    }
  }

  function exportFullBackup() {
    try {
      const json = buildLibraryBackupJson(folders, songs);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `basscours-sauvegarde-${dateStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        kind: 'ok',
        text: `Sauvegarde exportée (${folders.length} dossiers, ${songs.length} morceaux).`,
      });
    } catch (err) {
      setBackupFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async function handleBackupFileChange(file: File | undefined) {
    if (!file) return;
    try {
      const text = await file.text();
      await onImportBackupJson(text);
      setBackupFeedback({ kind: 'ok', text: 'Sauvegarde restaurée et fusionnée sans doublons.' });
    } catch (err) {
      setBackupFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  }

  function exportSongFile(song: LibrarySong) {
    const content = song.songsterrJsonPayload ?? song.payload;
    const isJson = Boolean(song.songsterrJsonPayload);
    const slug = `${song.title}-${song.artist}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const blob = new Blob([content], { type: isJson ? 'application/json' : 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isJson ? `${slug}.basscours.json` : song.fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  function toggleSongSelection(songId: string) {
    setSelectedSongIds((prev) => {
      const next = new Set(prev);
      if (next.has(songId)) next.delete(songId);
      else next.add(songId);
      return next;
    });
  }

  const selectedFilteredCount = useMemo(
    () => filteredSongs.filter((s) => selectedSongIds.has(s.id)).length,
    [filteredSongs, selectedSongIds]
  );

  function toggleSelectAllFiltered() {
    if (selectedFilteredCount === filteredSongs.length && filteredSongs.length > 0) {
      setSelectedSongIds((prev) => {
        const next = new Set(prev);
        filteredSongs.forEach((s) => next.delete(s.id));
        return next;
      });
    } else {
      setSelectedSongIds((prev) => {
        const next = new Set(prev);
        filteredSongs.forEach((s) => next.add(s.id));
        return next;
      });
    }
  }

  async function handleBatchZipDownload() {
    const targets =
      selectedFilteredCount > 0
        ? filteredSongs.filter((s) => selectedSongIds.has(s.id))
        : filteredSongs;
    if (targets.length === 0) return;

    setZipping(true);
    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();

      for (const song of targets) {
        const isJson = Boolean(song.songsterrJsonPayload);
        const slug = `${song.title}-${song.artist}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const rawExt = song.fileName.includes('.')
          ? `.${song.fileName.split('.').pop()}`
          : '.musicxml';
        const baseName = isJson ? `${slug}.basscours.json` : `${slug || 'partition'}${rawExt}`;

        let finalName = baseName;
        let idx = 2;
        while (usedNames.has(finalName)) {
          const dot = baseName.lastIndexOf('.');
          finalName =
            dot > 0
              ? `${baseName.slice(0, dot)}-${idx}${baseName.slice(dot)}`
              : `${baseName}-${idx}`;
          idx++;
        }
        usedNames.add(finalName);

        if (isJson && song.songsterrJsonPayload) {
          zip.file(finalName, song.songsterrJsonPayload);
        } else if (song.fileFormat === 'binary-base64') {
          zip.file(finalName, base64ToUint8(song.payload));
        } else {
          zip.file(finalName, song.payload);
        }
      }

      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `basscours-${targets.length}-morceaux.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setZipping(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[270px_minmax(0,1fr)] lg:items-start">
      <aside className="rounded-xl border border-[#2b253d] bg-[#161320] p-4 space-y-4">
        <div>
          <h2 className="font-['Outfit'] text-sm font-semibold text-white">Organiser par</h2>
          <div className="mt-2.5 grid grid-cols-2 gap-1 rounded-lg border border-[#2b253d] bg-[#0d0b12]/70 p-1">
            <button
              type="button"
              onClick={() => {
                setGroupMode('folders');
                setSelectedGroupKey('ALL');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                groupMode === 'folders' ? 'bg-[#663399] text-white font-semibold' : 'text-[#a39bb8] hover:text-white'
              }`}
            >
              <Folder className="h-3.5 w-3.5" />
              Dossiers
            </button>
            <button
              type="button"
              onClick={() => {
                setGroupMode('style');
                setSelectedGroupKey('ALL');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                groupMode === 'style' ? 'bg-[#663399] text-white font-semibold' : 'text-[#a39bb8] hover:text-white'
              }`}
            >
              <Disc3 className="h-3.5 w-3.5" />
              Styles
            </button>
            <button
              type="button"
              onClick={() => {
                setGroupMode('artist');
                setSelectedGroupKey('ALL');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                groupMode === 'artist' ? 'bg-[#663399] text-white font-semibold' : 'text-[#a39bb8] hover:text-white'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              Artistes
            </button>
            <button
              type="button"
              onClick={() => {
                setGroupMode('favorites');
                setSelectedGroupKey('ALL');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                groupMode === 'favorites' ? 'bg-[#663399] text-white font-semibold' : 'text-[#a39bb8] hover:text-white'
              }`}
            >
              <Star className="h-3.5 w-3.5" />
              Favoris
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <button
            type="button"
            onClick={() => {
              setSelectedGroupKey('ALL');
              setConfirmEmptyTrash(false);
            }}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              groupMode !== 'trash' && selectedGroupKey === 'ALL'
                ? 'bg-[#1e1a2b] text-white'
                : 'text-[#a39bb8] hover:bg-[#1e1a2b]/60 hover:text-white'
            }`}
          >
            <span>
              {groupMode === 'trash'
                ? 'Corbeille'
                : groupMode === 'favorites'
                ? 'Tous mes favoris'
                : 'Tous les morceaux'}
            </span>
            <span className="font-mono text-[11px] text-[#8f86a8] tabular-nums">
              {groupMode === 'trash'
                ? trashedSongs.length
                : groupMode === 'favorites'
                ? activeSongs.filter((s) => s.favorite).length
                : activeSongs.length}
            </span>
          </button>

          {groupBuckets.map((b) => (
            <div
              key={b.key}
              className={`group flex items-center justify-between rounded-lg px-3 py-2 text-xs transition-colors ${
                selectedGroupKey === b.key
                  ? 'bg-[#663399]/25 text-[#e3d1f7] font-semibold'
                  : 'text-[#b8b0cc] hover:bg-[#1e1a2b]/60'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedGroupKey(b.key)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <Folder className="h-3.5 w-3.5 shrink-0 text-[#c9a7eb]" />
                <span className="truncate">{b.label}</span>
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono text-[11px] text-[#8f86a8] tabular-nums">{b.count}</span>
                {b.deletable && b.count === 0 && (
                  <button
                    type="button"
                    onClick={() => void onDeleteFolder(b.key)}
                    className="opacity-0 group-hover:opacity-100 text-[#8f86a8] hover:text-red-400"
                    title="Supprimer ce dossier vide"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {groupMode === 'folders' && (
          <form onSubmit={(e) => void handleCreateFolderSubmit(e)} className="border-t border-[#2b253d] pt-3">
            <label className="mb-1.5 block text-[11px] text-[#8f86a8]">Nouveau dossier</label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newFolderInput}
                onChange={(e) => setNewFolderInput(e.target.value)}
                placeholder="Ex: Funk / Concert"
                className="min-w-0 flex-1 rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 text-xs text-white placeholder-[#6d6487] focus:border-[#8a4fd1] focus:outline-none"
              />
              <button
                type="submit"
                disabled={creatingFolder || !newFolderInput.trim()}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#663399] text-white hover:bg-[#7b42b5] disabled:opacity-40"
                title="Créer le dossier"
              >
                <FolderPlus className="h-4 w-4" />
              </button>
            </div>
          </form>
        )}

        <div className="border-t border-[#2b253d] pt-3 space-y-2">
          <button
            type="button"
            onClick={() => {
              setGroupMode('trash');
              setSelectedGroupKey('ALL');
              setConfirmEmptyTrash(false);
            }}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              groupMode === 'trash'
                ? 'bg-red-500/15 text-red-200 border border-red-500/30'
                : 'text-[#a39bb8] hover:bg-[#1e1a2b]/60 hover:text-white'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Trash2 className="h-3.5 w-3.5" />
              Corbeille
            </span>
            <span className="font-mono text-[11px] tabular-nums">{trashedSongs.length}</span>
          </button>

          <div className="grid grid-cols-1 gap-1.5 pt-1">
            <button
              type="button"
              onClick={exportFullBackup}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#0d0b12]/70 px-3 py-1.5 text-[11px] font-medium text-[#ede9f5] hover:bg-[#1e1a2b]"
            >
              <Save className="h-3.5 w-3.5 text-[#c9a7eb]" />
              Sauvegarder la base (.json)
            </button>
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#2b253d] bg-[#0d0b12]/70 px-3 py-1.5 text-[11px] font-medium text-[#c6bed8] hover:bg-[#1e1a2b] hover:text-white"
            >
              <ArchiveRestore className="h-3.5 w-3.5 text-[#c9a7eb]" />
              Restaurer une sauvegarde
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                void handleBackupFileChange(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
          </div>

          {backupFeedback && (
            <p
              className={`rounded-md px-2.5 py-1.5 text-[11px] ${
                backupFeedback.kind === 'ok'
                  ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border border-red-500/30 bg-red-500/10 text-red-200'
              }`}
            >
              {backupFeedback.text}
            </p>
          )}
        </div>
      </aside>

      <section className="rounded-xl border border-[#2b253d] bg-[#161320] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-['Outfit'] text-xl font-bold text-white">
              Ma bibliothèque
            </h1>
            <p className="mt-0.5 text-xs text-[#8f86a8]">
              {filteredSongs.length} morceau(x) · utilisez le bouton Importer en haut pour ajouter des partitions.
            </p>
          </div>
          <button
            type="button"
            disabled={importingCoursePack}
            onClick={onImportCoursePack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#3a3154] bg-[#1e1a2b] px-3.5 py-2 text-xs font-medium text-[#e3d1f7] transition-colors hover:border-[#8a4fd1] hover:text-white disabled:opacity-55 whitespace-nowrap shrink-0"
          >
            {importingCoursePack ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Radio className="h-3.5 w-3.5 text-[#e3c28d]" />
            )}
            {importingCoursePack ? 'Import du pack…' : 'Pack 10 morceaux du cours'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#7c7396]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher par titre, artiste, style ou dossier…"
              className="w-full rounded-lg border border-[#2b253d] bg-[#0d0b12]/80 py-2 pl-9 pr-9 text-xs text-white placeholder-[#6d6487] focus:border-[#8a4fd1] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-[#8f86a8] hover:text-white"
                aria-label="Effacer la recherche"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {filteredSongs.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                className="rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3 py-2 text-xs text-[#c6bed8] hover:text-white whitespace-nowrap shrink-0"
              >
                {selectedFilteredCount === filteredSongs.length
                  ? 'Tout désélectionner'
                  : `Tout cocher (${filteredSongs.length})`}
              </button>
              <button
                type="button"
                disabled={zipping}
                onClick={() => void handleBatchZipDownload()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#8a4fd1]/60 bg-[#663399]/20 px-3 py-2 text-xs font-semibold text-[#e3d1f7] hover:bg-[#663399] hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                title="Télécharger plusieurs partitions d’un coup dans une archive .zip"
              >
                {zipping ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {selectedFilteredCount > 0
                  ? `Télécharger la sélection (${selectedFilteredCount}) .zip`
                  : `Tout télécharger (${filteredSongs.length}) .zip`}
              </button>
            </div>
          )}
        </div>

        {batchReport && (
          <div className="rounded-xl border border-[#663399]/50 bg-[#663399]/10 p-3.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="font-semibold text-white">
                  Rapport d’import ({batchReport.sourceLabel}) : {batchReport.imported} importé(s)
                  {batchReport.duplicates.length > 0 ? ` · ${batchReport.duplicates.length} doublon(s) ignoré(s)` : ''}
                  {batchReport.failed.length > 0 ? ` · ${batchReport.failed.length} erreur(s)` : ''}
                </p>
                {batchReport.failed.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-amber-200">
                    {batchReport.failed.map((f, idx) => (
                      <li key={`${f.fileName}-${idx}`} className="flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span className="font-mono text-[11px]">{f.fileName}</span>
                        <span className="text-[#c6bed8]">— {f.reason}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {onDismissBatchReport && (
                <button
                  type="button"
                  onClick={onDismissBatchReport}
                  className="text-[#a39bb8] hover:text-white"
                  aria-label="Fermer le rapport"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {groupMode === 'trash' && trashedSongs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-100">
            <span>
              Les morceaux supprimés restent ici jusqu’à suppression définitive.
            </span>
            {confirmEmptyTrash ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onEmptyTrash();
                    setConfirmEmptyTrash(false);
                  }}
                  className="rounded-md bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-500"
                >
                  Confirmer ({trashedSongs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEmptyTrash(false)}
                  className="rounded-md border border-[#2b253d] bg-[#161320] px-2.5 py-1 text-[#ede9f5]"
                >
                  Annuler
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmEmptyTrash(true)}
                className="rounded-md border border-red-400/50 px-3 py-1 font-semibold text-red-200 hover:bg-red-500/20"
              >
                Vider la corbeille
              </button>
            )}
          </div>
        )}

        {filteredSongs.length === 0 ? (
          <div className="rounded-xl border border-[#2b253d] bg-[#0d0b12]/50 px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#ede9f5]">
              {groupMode === 'trash' ? 'La corbeille est vide' : 'Aucun morceau dans cette sélection'}
            </p>
            <p className="mt-1 text-xs text-[#8f86a8]">
              {groupMode === 'trash'
                ? 'Les partitions supprimées peuvent être restaurées depuis cet espace.'
                : 'Importez un morceau depuis Songsterr (HAR) ou depuis vos fichiers Guitar Pro / MusicXML.'}
            </p>
            {groupMode !== 'trash' && (
              <button
                type="button"
                onClick={onOpenHarModal}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5]"
              >
                <Radio className="h-3.5 w-3.5" />
                Importer depuis Songsterr
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#2b253d] rounded-xl border border-[#2b253d] bg-[#0d0b12]/50">
            {filteredSongs.map((song) => {
              const isCurrent = activeLibrarySongId === song.id;
              const isChecked = selectedSongIds.has(song.id);
              const folderLabel = folderNameMap.get(song.folderId) ?? 'Non classé';
              return (
                <div
                  key={song.id}
                  className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors ${
                    isCurrent ? 'bg-[#663399]/10' : 'hover:bg-[#1e1a2b]/50'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSongSelection(song.id)}
                      aria-label={`Sélectionner ${song.title}`}
                      className="mt-1 h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#663399]"
                    />

                    <button
                      type="button"
                      onClick={() => void onToggleFavorite(song.id)}
                      className={`mt-0.5 shrink-0 ${
                        song.favorite ? 'text-amber-400' : 'text-[#5c5375] hover:text-amber-300'
                      }`}
                      title={song.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                    >
                      <Star className={`h-4 w-4 ${song.favorite ? 'fill-current' : ''}`} />
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-['Outfit'] text-sm font-semibold text-white">
                          {song.title}
                        </span>
                        <span aria-hidden="true" className="text-[#5c5375]">
                          ·
                        </span>
                        <span className="truncate text-xs font-medium text-[#c6bed8]">{song.artist}</span>
                        {isCurrent && (
                          <>
                            <span aria-hidden="true" className="text-[#5c5375]">
                              ·
                            </span>
                            <span className="text-xs font-semibold text-[#c9a7eb]">En cours</span>
                          </>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#8f86a8]">
                        <span>{song.style}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#c9a7eb]">{folderLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{song.tempoBpm} BPM</span>
                        <span aria-hidden="true">·</span>
                        <span>{song.tuningLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{song.difficulty}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {groupMode === 'trash' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void onRestoreSong(song.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restaurer
                        </button>
                        <button
                          type="button"
                          onClick={() => void onPermanentDeleteSong(song.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/25"
                          title="Supprimer définitivement"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Supprimer
                        </button>
                      </>
                    ) : (
                      <>
                        <select
                          value={song.folderId}
                          onChange={(e) => void onUpdateSongMeta(song.id, { folderId: e.target.value })}
                          aria-label={`Dossier pour ${song.title}`}
                          className="rounded-md border border-[#2b253d] bg-[#161320] px-2 py-1 text-[11px] text-[#ede9f5]"
                        >
                          {folders.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>

                        <select
                          value={song.mastery}
                          onChange={(e) =>
                            void onUpdateSongMeta(song.id, { mastery: e.target.value as SongMastery })
                          }
                          aria-label={`Progression pour ${song.title}`}
                          className="rounded-md border border-[#2b253d] bg-[#161320] px-2 py-1 text-[11px] text-[#ede9f5]"
                        >
                          {(Object.keys(MASTERY_LABELS) as SongMastery[]).map((m) => (
                            <option key={m} value={m}>
                              {MASTERY_LABELS[m]}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => exportSongFile(song)}
                          className="rounded-md border border-[#2b253d] bg-[#1e1a2b] p-1.5 text-[#c6bed8] hover:text-white"
                          title="Télécharger la partition"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => void onDeleteSong(song.id)}
                          className="rounded-md border border-[#2b253d] bg-[#1e1a2b] p-1.5 text-[#8f86a8] hover:border-red-500/60 hover:text-red-400"
                          title="Mettre à la corbeille"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onPlaySong(song)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#663399] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7b42b5] whitespace-nowrap shrink-0"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          Pratiquer
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
