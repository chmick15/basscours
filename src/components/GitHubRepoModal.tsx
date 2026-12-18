import {
  Check,
  Copy,
  Download,
  FileCode2,
  Folder,
  FolderPlus,
  GitBranch,
  Github,
  Loader2,
  Music,
  Search,
  X,
} from 'lucide-react';
import JSZip from 'jszip';
import { useEffect, useMemo, useState } from 'react';
import {
  fetchGitHubBranches,
  fetchGitHubRawFileBytes,
  fetchGitHubRepoMetadata,
  fetchGitHubTree,
  formatBytes,
  getGitHubZipUrl,
  GitHubRepoMetadata,
  GitHubTreeEntry,
  isScoreFile,
  isTextPreviewable,
  parseGitHubRepoUrl,
} from '../lib/githubApi';

interface GitHubRepoModalProps {
  open: boolean;
  onClose: () => void;
  onLoadScoreFromGitHub: (fileName: string, bytes: Uint8Array, sourceLabel: string) => Promise<void>;
  onBatchImportFromGitHub?: (
    items: Array<{ fileName: string; bytes: Uint8Array; sourceLabel: string }>
  ) => Promise<number>;
}

const DEFAULT_REPO_URL = 'https://github.com/chmick15/bass_cours';

export function GitHubRepoModal({
  open,
  onClose,
  onLoadScoreFromGitHub,
  onBatchImportFromGitHub,
}: GitHubRepoModalProps) {
  const [repoUrl, setRepoUrl] = useState(DEFAULT_REPO_URL);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [metadata, setMetadata] = useState<GitHubRepoMetadata | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [activeBranch, setActiveBranch] = useState('');
  const [entries, setEntries] = useState<GitHubTreeEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'scores'>('scores');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [loadingScorePath, setLoadingScorePath] = useState<string | null>(null);
  const [copiedClone, setCopiedClone] = useState(false);
  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(() => new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchNotice, setBatchNotice] = useState('');

  async function loadRepository(targetUrl: string, forcedBranch?: string) {
    setLoading(true);
    setError('');
    setSelectedPath(null);
    setPreviewText(null);

    try {
      const parsed = parseGitHubRepoUrl(targetUrl);
      const [meta, branchList] = await Promise.all([
        fetchGitHubRepoMetadata(parsed.owner, parsed.repo),
        fetchGitHubBranches(parsed.owner, parsed.repo),
      ]);

      const branchToUse = forcedBranch || parsed.branch || meta.defaultBranch;
      const tree = await fetchGitHubTree(parsed.owner, parsed.repo, branchToUse);

      setMetadata(meta);
      setBranches(branchList.length ? branchList : [branchToUse]);
      setActiveBranch(branchToUse);
      setEntries(tree.entries);
      setTruncated(tree.truncated);

      if (parsed.subPath) {
        setSearchQuery(parsed.subPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open && !metadata && !loading) {
      void loadRepository(DEFAULT_REPO_URL);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries
      .filter((entry) => {
        if (filterMode === 'scores' && entry.type === 'blob' && !isScoreFile(entry.path)) {
          return false;
        }
        if (filterMode === 'scores' && entry.type === 'tree') {
          return entries.some(
            (child) =>
              child.type === 'blob' &&
              child.path.startsWith(`${entry.path}/`) &&
              isScoreFile(child.path)
          );
        }
        if (q && !entry.path.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'tree' ? -1 : 1;
        return a.path.localeCompare(b.path);
      });
  }, [entries, filterMode, searchQuery]);

  const filteredScoreEntries = useMemo(
    () => filteredEntries.filter((e) => e.type === 'blob' && isScoreFile(e.path)),
    [filteredEntries]
  );

  const selectedScoreEntries = useMemo(() => {
    const checked = filteredScoreEntries.filter((e) => checkedPaths.has(e.path));
    return checked.length > 0 ? checked : filteredScoreEntries;
  }, [filteredScoreEntries, checkedPaths]);

  const totalFiles = useMemo(() => entries.filter((e) => e.type === 'blob').length, [entries]);
  const totalScores = useMemo(
    () => entries.filter((e) => e.type === 'blob' && isScoreFile(e.path)).length,
    [entries]
  );

  function toggleCheckedPath(path: string) {
    setCheckedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  async function fetchEntriesBytes(targets: GitHubTreeEntry[]) {
    if (!metadata) return [];
    const results: Array<{ fileName: string; bytes: Uint8Array; sourceLabel: string }> = [];
    for (const entry of targets) {
      const bytes = await fetchGitHubRawFileBytes(
        metadata.owner,
        metadata.repo,
        activeBranch,
        entry.path
      );
      const fileName = entry.path.split('/').pop() ?? entry.path;
      results.push({ fileName, bytes, sourceLabel: `${metadata.fullName}/${entry.path}` });
    }
    return results;
  }

  async function handleBatchImport() {
    if (!onBatchImportFromGitHub || selectedScoreEntries.length === 0) return;
    setBatchBusy(true);
    setError('');
    setBatchNotice('');
    try {
      const items = await fetchEntriesBytes(selectedScoreEntries);
      const count = await onBatchImportFromGitHub(items);
      setBatchNotice(`${count} partition(s) importée(s) dans votre bibliothèque.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleBatchDownloadZip() {
    if (selectedScoreEntries.length === 0) return;
    setBatchBusy(true);
    setError('');
    try {
      const items = await fetchEntriesBytes(selectedScoreEntries);
      const zip = new JSZip();
      for (const item of items) {
        zip.file(item.fileName, item.bytes);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${metadata?.repo || 'github'}-partitions-${items.length}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleSelectEntry(entry: GitHubTreeEntry) {
    if (entry.type === 'tree') {
      setSearchQuery(entry.path + '/');
      return;
    }

    setSelectedPath(entry.path);
    setPreviewText(null);

    if (!metadata || !isTextPreviewable(entry.path)) {
      return;
    }

    setPreviewLoading(true);
    try {
      const bytes = await fetchGitHubRawFileBytes(
        metadata.owner,
        metadata.repo,
        activeBranch,
        entry.path
      );
      const text = new TextDecoder().decode(bytes);
      setPreviewText(text.length > 80000 ? `${text.slice(0, 80000)}\n\n… (aperçu tronqué à 80 Ko)` : text);
    } catch (err) {
      setPreviewText(`Erreur lors de la lecture du fichier : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleLoadScore(entry: GitHubTreeEntry) {
    if (!metadata) return;
    setLoadingScorePath(entry.path);
    setError('');
    try {
      const bytes = await fetchGitHubRawFileBytes(
        metadata.owner,
        metadata.repo,
        activeBranch,
        entry.path
      );
      const fileName = entry.path.split('/').pop() ?? entry.path;
      await onLoadScoreFromGitHub(fileName, bytes, `${metadata.fullName}/${entry.path}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingScorePath(null);
    }
  }

  async function handleCopyClone() {
    if (!metadata) return;
    try {
      await navigator.clipboard.writeText(`git clone ${metadata.cloneUrl}`);
      setCopiedClone(true);
      setTimeout(() => setCopiedClone(false), 1800);
    } catch {
      // Clipboard might be restricted in some iframes
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d0b12]/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Explorateur de dépôt GitHub public"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#2b253d] bg-[#161320] text-[#ede9f5] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#2b253d] px-5 py-4">
          <div className="flex items-center gap-3">
            <Github className="h-5 w-5 text-[#c9a7eb]" />
            <div>
              <h2 className="font-['Outfit'] text-lg font-semibold text-white">
                Explorer un dépôt GitHub public
              </h2>
              <p className="text-xs text-[#8f86a8]">
                Connectez-vous à l’API GitHub pour lister les fichiers, inspecter le contenu ou charger une partition.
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

        {/* URL input bar */}
        <form
          className="flex flex-wrap items-center gap-2 border-b border-[#2b253d] bg-[#0d0b12]/60 px-5 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            void loadRepository(repoUrl);
          }}
        >
          <input
            type="text"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="https://github.com/proprietaire/depot"
            className="min-w-[260px] flex-1 rounded-lg border border-[#2b253d] bg-[#161320] px-3 py-2 font-mono text-xs text-white placeholder-[#6d6487] focus:border-[#8a4fd1] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Github className="h-3.5 w-3.5" />}
            Accéder au dépôt
          </button>
        </form>

        {/* Error / Success banner */}
        {error && (
          <div className="border-b border-red-900/60 bg-red-950/40 px-5 py-2.5 text-xs text-red-300">
            {error}
          </div>
        )}
        {batchNotice && !error && (
          <div className="border-b border-[#663399]/60 bg-[#663399]/15 px-5 py-2.5 text-xs text-[#e3d1f7]">
            {batchNotice}
          </div>
        )}

        {/* Repo metadata + controls */}
        {metadata && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] px-5 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono font-semibold text-white">{metadata.fullName}</span>
              <span className="text-[#5c5375]" aria-hidden="true">
                ·
              </span>
              <span className="text-[#8f86a8] tabular-nums">{totalFiles} fichiers</span>
              <span className="text-[#5c5375]" aria-hidden="true">
                ·
              </span>
              <span className="text-[#c9a7eb] tabular-nums">{totalScores} partition(s)</span>
              {truncated && (
                <span className="text-amber-400">(arborescence tronquée par GitHub)</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-[#8f86a8]">
                <GitBranch className="h-3.5 w-3.5" />
                <select
                  value={activeBranch}
                  onChange={(e) => {
                    const nextBranch = e.target.value;
                    setActiveBranch(nextBranch);
                    void loadRepository(`${metadata.htmlUrl}`, nextBranch);
                  }}
                  className="rounded-md border border-[#2b253d] bg-[#1e1a2b] px-2 py-1 font-mono text-xs text-white"
                >
                  {branches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={handleCopyClone}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2b253d] bg-[#1e1a2b] px-2.5 py-1.5 text-xs text-[#ede9f5] hover:bg-[#2b253d] whitespace-nowrap shrink-0"
                title={`git clone ${metadata.cloneUrl}`}
              >
                {copiedClone ? <Check className="h-3.5 w-3.5 text-[#c9a7eb]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedClone ? 'Copié' : 'git clone'}
              </button>

              <a
                href={getGitHubZipUrl(metadata.owner, metadata.repo, activeBranch)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2b253d] bg-[#1e1a2b] px-2.5 py-1.5 text-xs text-[#ede9f5] hover:bg-[#2b253d] whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Archive ZIP
              </a>
            </div>
          </div>
        )}

        {/* File explorer & preview split */}
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12">
          {/* Left: File Tree List */}
          <div className="flex min-h-[340px] flex-col border-b border-[#2b253d] md:col-span-6 md:border-r md:border-b-0">
            <div className="flex items-center gap-2 border-b border-[#2b253d] p-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#7c7396]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtrer les fichiers (ex: musiques/)"
                  className="w-full rounded-md border border-[#2b253d] bg-[#0d0b12]/70 py-1.5 pl-8 pr-7 text-xs text-white placeholder-[#6d6487] focus:border-[#8a4fd1] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-2 text-[#8f86a8] hover:text-white"
                    aria-label="Effacer le filtre"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center rounded-md border border-[#2b253d] bg-[#0d0b12]/70 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`rounded px-2.5 py-1 whitespace-nowrap shrink-0 ${
                    filterMode === 'all' ? 'bg-[#1e1a2b] text-white' : 'text-[#8f86a8] hover:text-white'
                  }`}
                >
                  Tous
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('scores')}
                  className={`rounded px-2.5 py-1 whitespace-nowrap shrink-0 ${
                    filterMode === 'scores' ? 'bg-[#663399] text-white font-semibold' : 'text-[#8f86a8] hover:text-white'
                  }`}
                >
                  Partitions
                </button>
              </div>
            </div>

            {!loading && filteredScoreEntries.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2b253d] bg-[#0d0b12]/50 px-3 py-2 text-[11px]">
                <span className="text-[#a39bb8] tabular-nums">
                  {checkedPaths.size > 0
                    ? `${checkedPaths.size} sélectionnée(s)`
                    : `${filteredScoreEntries.length} partition(s)`}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatchDownloadZip()}
                    className="inline-flex items-center gap-1 rounded border border-[#2b253d] bg-[#1e1a2b] px-2.5 py-1 font-medium text-[#ede9f5] hover:bg-[#2b253d] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Download className="h-3 w-3" />
                    Télécharger ({selectedScoreEntries.length}) .zip
                  </button>
                  {onBatchImportFromGitHub && (
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => void handleBatchImport()}
                      className="inline-flex items-center gap-1 rounded bg-[#663399] px-2.5 py-1 font-semibold text-white hover:bg-[#7b42b5] disabled:opacity-50 whitespace-nowrap"
                    >
                      {batchBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <FolderPlus className="h-3 w-3" />
                      )}
                      Importer en lot ({selectedScoreEntries.length})
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-[#2b253d]/70">
              {loading && (
                <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#8f86a8]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#c9a7eb]" />
                  Connexion à l’API GitHub…
                </div>
              )}

              {!loading && filteredEntries.length === 0 && (
                <div className="px-4 py-10 text-center text-xs text-[#7c7396]">
                  Aucun fichier trouvé pour ce filtre.
                </div>
              )}

              {!loading &&
                filteredEntries.map((entry) => {
                  const score = entry.type === 'blob' && isScoreFile(entry.path);
                  const selected = selectedPath === entry.path;
                  return (
                    <div
                      key={entry.path}
                      className={`flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors ${
                        selected ? 'bg-[#1e1a2b]' : 'hover:bg-[#1e1a2b]/40'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        {score && (
                          <input
                            type="checkbox"
                            checked={checkedPaths.has(entry.path)}
                            onChange={() => toggleCheckedPath(entry.path)}
                            aria-label={`Cocher ${entry.path}`}
                            className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#663399]"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => void handleSelectEntry(entry)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          {entry.type === 'tree' ? (
                            <Folder className="h-3.5 w-3.5 shrink-0 text-[#c9a7eb]" />
                          ) : score ? (
                            <Music className="h-3.5 w-3.5 shrink-0 text-[#c9a7eb]" />
                          ) : (
                            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#8f86a8]" />
                          )}
                          <span className="truncate font-mono text-[#ede9f5]">{entry.path}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {entry.size !== undefined && (
                          <span className="font-mono text-[11px] text-[#7c7396] tabular-nums">
                            {formatBytes(entry.size)}
                          </span>
                        )}
                        {score && (
                          <button
                            type="button"
                            disabled={loadingScorePath === entry.path}
                            onClick={() => void handleLoadScore(entry)}
                            className="rounded-md bg-[#663399] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7b42b5] disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            {loadingScorePath === entry.path ? 'Chargement…' : 'Charger'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Right: File Content Preview */}
          <div className="flex min-h-[260px] flex-col bg-[#0d0b12]/70 md:col-span-6">
            <div className="flex items-center justify-between border-b border-[#2b253d] px-4 py-2.5 text-xs">
              <span className="truncate font-mono text-[#c6bed8]">
                {selectedPath ?? 'Sélectionne un fichier pour voir son contenu'}
              </span>
              {selectedPath && isScoreFile(selectedPath) && (
                <button
                  type="button"
                  onClick={() => {
                    const entry = entries.find((e) => e.path === selectedPath);
                    if (entry) void handleLoadScore(entry);
                  }}
                  className="rounded-md bg-[#663399] px-3 py-1 text-xs font-semibold text-white hover:bg-[#7b42b5] whitespace-nowrap shrink-0"
                >
                  Ouvrir dans le lecteur
                </button>
              )}
            </div>

            <div className="flex-1 overflow-auto p-4">
              {previewLoading && (
                <div className="flex items-center gap-2 text-xs text-[#8f86a8]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Lecture du fichier…
                </div>
              )}

              {!previewLoading && previewText !== null && (
                <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[#c6bed8]">
                  {previewText}
                </pre>
              )}

              {!previewLoading && previewText === null && (
                <div className="flex h-full flex-col items-center justify-center text-center text-xs text-[#7c7396]">
                  {selectedPath
                    ? 'Aperçu texte indisponible pour ce format binaire.'
                    : 'Clique sur un fichier à gauche pour inspecter son contenu ou charger une partition.'}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
