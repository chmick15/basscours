export interface ParsedGitHubUrl {
  owner: string;
  repo: string;
  branch?: string;
  subPath?: string;
}

export interface GitHubRepoMetadata {
  owner: string;
  repo: string;
  fullName: string;
  description: string | null;
  defaultBranch: string;
  stars: number;
  htmlUrl: string;
  cloneUrl: string;
}

export interface GitHubTreeEntry {
  path: string;
  type: 'blob' | 'tree';
  size?: number;
  sha: string;
}

const SCORE_EXTENSIONS = new Set([
  '.gp3',
  '.gp4',
  '.gp5',
  '.gpx',
  '.gp',
  '.gp7',
  '.gp8',
  '.musicxml',
  '.xml',
  '.mxl',
  '.capx',
  '.atx',
  '.json',
]);

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.cjs',
  '.mjs',
  '.json',
  '.css',
  '.html',
  '.xml',
  '.musicxml',
  '.yml',
  '.yaml',
  '.atx',
  '.gitignore',
]);

export function parseGitHubRepoUrl(input: string): ParsedGitHubUrl {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Entre une URL de dépôt GitHub public (ex: https://github.com/chmick15/bass_cours).');
  }

  // Support shorthand "owner/repo"
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmed)) {
    const [owner, repoRaw] = trimmed.split('/');
    return { owner, repo: repoRaw.replace(/\.git$/, '') };
  }

  let url: URL;
  try {
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error('URL GitHub invalide.');
  }

  if (!/^(www\.)?github\.com$/i.test(url.hostname)) {
    throw new Error('Seules les URL github.com sont acceptées.');
  }

  const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error('L’URL doit contenir le propriétaire et le nom du dépôt (ex: github.com/owner/repo).');
  }

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/, '');

  let branch: string | undefined;
  let subPath: string | undefined;
  if (parts[2] === 'tree' && parts[3]) {
    branch = parts[3];
    if (parts.length > 4) {
      subPath = parts.slice(4).join('/');
    }
  }

  return { owner, repo, branch, subPath };
}

export function isScoreFile(path: string): boolean {
  const lower = path.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return false;
  return SCORE_EXTENSIONS.has(lower.slice(dot));
}

export function isTextPreviewable(path: string): boolean {
  const lower = path.toLowerCase();
  const fileName = lower.split('/').pop() ?? '';
  if (fileName === 'license' || fileName === '.gitignore') return true;
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return false;
  return TEXT_EXTENSIONS.has(lower.slice(dot));
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

async function githubFetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error('Dépôt, branche ou fichier introuvable (ou dépôt privé).');
    }
    if (response.status === 403) {
      throw new Error('Limite de requêtes de l’API GitHub atteinte. Réessaie dans quelques minutes.');
    }
    throw new Error(`Erreur API GitHub (${response.status}).`);
  }

  return (await response.json()) as T;
}

export async function fetchGitHubRepoMetadata(owner: string, repo: string): Promise<GitHubRepoMetadata> {
  const data = await githubFetchJson<{
    full_name: string;
    description: string | null;
    default_branch: string;
    stargazers_count: number;
    html_url: string;
    clone_url: string;
  }>(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);

  return {
    owner,
    repo,
    fullName: data.full_name,
    description: data.description,
    defaultBranch: data.default_branch,
    stars: data.stargazers_count,
    htmlUrl: data.html_url,
    cloneUrl: data.clone_url,
  };
}

export async function fetchGitHubBranches(owner: string, repo: string): Promise<string[]> {
  const branches = await githubFetchJson<Array<{ name: string }>>(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=50`
  );
  return branches.map((b) => b.name);
}

export async function fetchGitHubTree(
  owner: string,
  repo: string,
  branch: string
): Promise<{ entries: GitHubTreeEntry[]; truncated: boolean }> {
  const data = await githubFetchJson<{
    truncated: boolean;
    tree: Array<{ path: string; type: 'blob' | 'tree'; size?: number; sha: string }>;
  }>(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/git/trees/${encodeURIComponent(branch)}?recursive=1`
  );

  return {
    truncated: Boolean(data.truncated),
    entries: data.tree.map((item) => ({
      path: item.path,
      type: item.type,
      size: item.size,
      sha: item.sha,
    })),
  };
}

export async function fetchGitHubRawFileBytes(
  owner: string,
  repo: string,
  branch: string,
  filePath: string
): Promise<Uint8Array> {
  const encodedPath = filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo
  )}/${encodeURIComponent(branch)}/${encodedPath}`;

  const response = await fetch(rawUrl);
  if (!response.ok) {
    throw new Error(`Impossible de télécharger ${filePath} depuis GitHub (${response.status}).`);
  }
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

export function getGitHubZipUrl(owner: string, repo: string, branch: string): string {
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo
  )}/archive/refs/heads/${encodeURIComponent(branch)}.zip`;
}
