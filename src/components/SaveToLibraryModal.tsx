import { FolderPlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LibraryFolder, SongDifficulty, STYLE_PRESETS } from '../lib/libraryStore';

interface SaveToLibraryModalProps {
  open: boolean;
  folders: LibraryFolder[];
  defaultTitle: string;
  defaultArtist: string;
  defaultStyle?: string;
  defaultTempoBpm: number;
  onClose: () => void;
  onConfirm: (data: {
    title: string;
    artist: string;
    style: string;
    difficulty: SongDifficulty;
    folderId: string;
    newFolderName?: string;
  }) => Promise<void>;
}

export function SaveToLibraryModal({
  open,
  folders,
  defaultTitle,
  defaultArtist,
  defaultStyle,
  defaultTempoBpm,
  onClose,
  onConfirm,
}: SaveToLibraryModalProps) {
  const [title, setTitle] = useState(defaultTitle);
  const [artist, setArtist] = useState(defaultArtist);
  const [style, setStyle] = useState(defaultStyle || STYLE_PRESETS[0]);
  const [difficulty, setDifficulty] = useState<SongDifficulty>('Intermédiaire');
  const [folderId, setFolderId] = useState(folders[0]?.id ?? 'new');
  const [newFolderName, setNewFolderName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setTitle(defaultTitle);
      setArtist(defaultArtist);
      setStyle(defaultStyle || STYLE_PRESETS[0]);
      setFolderId(folders[0]?.id ?? 'new');
      setNewFolderName('');
      setError('');
    }
  }, [open, defaultTitle, defaultArtist, defaultStyle, folders]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onConfirm({
        title: title.trim() || defaultTitle || 'Morceau sans titre',
        artist: artist.trim() || 'Artiste inconnu',
        style,
        difficulty,
        folderId: folderId === 'new' ? '' : folderId,
        newFolderName: folderId === 'new' ? newFolderName.trim() : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d0b12]/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Sauvegarder dans la bibliothèque"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-xl border border-[#2b253d] bg-[#161320] p-5 text-[#ede9f5] shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between border-b border-[#2b253d] pb-3">
          <div className="flex items-center gap-2">
            <FolderPlus className="h-4 w-4 text-[#c9a7eb]" />
            <h2 className="font-['Outfit'] text-base font-semibold text-white">
              Sauvegarder dans un dossier
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#2b253d] p-1.5 text-[#a39bb8] hover:bg-[#1e1a2b] hover:text-white"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-[#8f86a8]">
          Classez ce morceau ({defaultTempoBpm} BPM) par dossier, style ou artiste.
        </p>

        {error && (
          <div className="rounded-lg border border-red-900/70 bg-red-950/40 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] text-[#8f86a8]">Titre</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[#8f86a8]">Artiste</label>
            <input
              type="text"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              className="w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] text-[#8f86a8]">Style</label>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
              >
                {STYLE_PRESETS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[#8f86a8]">Difficulté</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as SongDifficulty)}
                className="w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
              >
                <option value="Débutant">Débutant</option>
                <option value="Intermédiaire">Intermédiaire</option>
                <option value="Confirmé">Confirmé</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[#8f86a8]">Dossier</label>
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              className="w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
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
                required
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Ex: Funk Slap / Muse"
                className="w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-3 py-2 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#2b253d] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#2b253d] px-3.5 py-2 text-xs font-medium text-[#b8b0cc] hover:bg-[#1e1a2b]"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5] disabled:opacity-50"
          >
            {saving ? 'Enregistrement…' : 'Sauvegarder'}
          </button>
        </div>
      </form>
    </div>
  );
}
