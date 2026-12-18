export type SongDifficulty = 'Débutant' | 'Intermédiaire' | 'Confirmé';
export type SongMastery = 'nouveau' | 'en_cours' | 'maitrise';
export type SongSourceType = 'builtin' | 'har' | 'local' | 'github';
export type SongContentFormat = 'musicxml' | 'songsterr-json' | 'alphatex' | 'binary-base64';

export interface LibraryFolder {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
}

export interface LibrarySong {
  id: string;
  title: string;
  artist: string;
  style: string;
  folderId: string;
  difficulty: SongDifficulty;
  mastery: SongMastery;
  favorite: boolean;
  tempoBpm: number;
  tuningLabel: string;
  measureCount: number;
  trackCount: number;
  hasBassTrack: boolean;
  source: SongSourceType;
  fileFormat: SongContentFormat;
  fileName: string;
  songsterrSongId?: number;
  contentHash?: string;
  /** Raw text (MusicXML, JSON, AlphaTex) or base64 for binary GP files */
  payload: string;
  /** Optional Songsterr export JSON kept alongside MusicXML for re-export */
  songsterrJsonPayload?: string;
  createdAt: number;
  lastPlayedAt?: number;
}

export const STYLE_PRESETS = [
  'Rock Alternatif',
  'Classic Rock',
  'Funk / Soul',
  'Pop / Indie',
  'Metal / Hard Rock',
  'Jazz / Blues',
  'Reggae / Ska',
  'Exercice / Gammes',
];

const DB_NAME = 'basscours_pollitos_db';
const DB_VERSION = 1;
const STORE_SONGS = 'songs';
const STORE_FOLDERS = 'folders';
const LS_META_KEY = 'basscours_library_seeded_v1';

export const DEFAULT_FOLDERS: LibraryFolder[] = [
  { id: 'folder-favorites-pollitos', name: 'Morceaux Pollitos', description: 'Mes titres essentiels à la basse', createdAt: 1 },
  { id: 'folder-rock', name: 'Rock & Grunge', description: 'Lignes de basse rock et alternatif', createdAt: 2 },
  { id: 'folder-groove', name: 'Groove & Exercices', description: 'Gammes, walking et exercices rythmiques', createdAt: 3 },
];

export const DEMO_GROOVE_ALPHATEX = String.raw`\title "Exercice Basse — Groove & Gamme Pollito"
\artist "BassCours Studio"
\tempo 96
\track "Electric Bass" { instrument electricbassfinger }
\tuning (G2 D2 A1 E1)
\ts (4 4)
:8 3.4 3.4 5.4 3.4 0.3 2.3 3.3 2.3 | :8 0.3 0.3 2.3 3.3 5.3 3.3 2.3 0.3 | :4 3.4 5.4 3.3 2.3 | :2 3.4 r`;

export function normalizeSongKeyPart(value?: string): string {
  return (value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function computeContentHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function findDuplicateSong(
  songs: LibrarySong[],
  candidate: {
    title?: string;
    artist?: string;
    songsterrSongId?: number;
    payload?: string;
  }
): LibrarySong | undefined {
  const normTitle = normalizeSongKeyPart(candidate.title);
  const normArtist = normalizeSongKeyPart(candidate.artist);
  const candHash = candidate.payload ? computeContentHash(candidate.payload) : undefined;

  return songs.find((existing) => {
    if (
      candidate.songsterrSongId !== undefined &&
      existing.songsterrSongId !== undefined &&
      candidate.songsterrSongId === existing.songsterrSongId
    ) {
      return true;
    }

    if (candHash && (existing.contentHash ?? computeContentHash(existing.payload)) === candHash) {
      return true;
    }

    if (!normTitle) return false;
    const exTitle = normalizeSongKeyPart(existing.title);
    const exArtist = normalizeSongKeyPart(existing.artist);
    if (exTitle !== normTitle) return false;

    // Same title and either same artist or one side has generic unknown artist
    const generic = new Set(['', 'artiste inconnu', 'artiste songsterr', 'unknown']);
    if (exArtist === normArtist) return true;
    if (generic.has(exArtist) || generic.has(normArtist)) return true;

    return false;
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible dans ce navigateur.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SONGS)) {
        db.createObjectStore(STORE_SONGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Erreur d'ouverture IndexedDB."));
  });
}

function txGetAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

function txPut<T>(db: IDBDatabase, storeName: string, item: T): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function txDelete(db: IDBDatabase, storeName: string, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function initializeAndLoadLibrary(baseUrl: string): Promise<{
  folders: LibraryFolder[];
  songs: LibrarySong[];
}> {
  const db = await openDb();
  let [folders, songs] = await Promise.all([
    txGetAll<LibraryFolder>(db, STORE_FOLDERS),
    txGetAll<LibrarySong>(db, STORE_SONGS),
  ]);

  if (folders.length === 0) {
    for (const f of DEFAULT_FOLDERS) {
      await txPut(db, STORE_FOLDERS, f);
    }
    folders = [...DEFAULT_FOLDERS];
  }

  const alreadySeeded = typeof localStorage !== 'undefined' && localStorage.getItem(LS_META_KEY) === '1';
  if (songs.length === 0 && !alreadySeeded) {
    let creepXml = '';
    try {
      const res = await fetch(`${baseUrl}musiques/Creep-Radiohead-test.musicxml`);
      if (res.ok) {
        creepXml = await res.text();
      }
    } catch {
      // Ignore if offline/missing
    }

    const seededSongs: LibrarySong[] = [];
    if (creepXml) {
      seededSongs.push({
        id: 'builtin-creep-radiohead',
        title: 'Creep',
        artist: 'Radiohead',
        style: 'Rock Alternatif',
        folderId: 'folder-rock',
        difficulty: 'Débutant',
        mastery: 'en_cours',
        favorite: true,
        tempoBpm: 92,
        tuningLabel: '4 cordes (E A D G)',
        measureCount: 91,
        trackCount: 8,
        hasBassTrack: true,
        source: 'builtin',
        fileFormat: 'musicxml',
        fileName: 'Creep-Radiohead-test.musicxml',
        songsterrSongId: 97,
        contentHash: computeContentHash(creepXml),
        payload: creepXml,
        createdAt: Date.now() - 1000,
      });
    }

    seededSongs.push({
      id: 'builtin-groove-pollito',
      title: 'Groove & Gamme Pollito',
      artist: 'BassCours Studio',
      style: 'Exercice / Gammes',
      folderId: 'folder-groove',
      difficulty: 'Débutant',
      mastery: 'nouveau',
      favorite: false,
      tempoBpm: 96,
      tuningLabel: '4 cordes (E A D G)',
      measureCount: 4,
      trackCount: 1,
      hasBassTrack: true,
      source: 'builtin',
      fileFormat: 'alphatex',
      fileName: 'groove-pollito.atx',
      contentHash: computeContentHash(DEMO_GROOVE_ALPHATEX),
      payload: DEMO_GROOVE_ALPHATEX,
      createdAt: Date.now(),
    });

    for (const s of seededSongs) {
      await txPut(db, STORE_SONGS, s);
    }
    songs = seededSongs;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_META_KEY, '1');
    }
  }

  db.close();
  folders.sort((a, b) => a.createdAt - b.createdAt);
  songs.sort((a, b) => b.createdAt - a.createdAt);
  return { folders, songs };
}

export async function saveLibraryFolder(folder: LibraryFolder): Promise<void> {
  const db = await openDb();
  await txPut(db, STORE_FOLDERS, folder);
  db.close();
}

export async function deleteLibraryFolder(folderId: string): Promise<void> {
  const db = await openDb();
  await txDelete(db, STORE_FOLDERS, folderId);
  db.close();
}

export async function saveLibrarySong(song: LibrarySong): Promise<void> {
  const db = await openDb();
  const withHash: LibrarySong = {
    ...song,
    contentHash: song.contentHash ?? computeContentHash(song.payload),
  };
  await txPut(db, STORE_SONGS, withHash);
  db.close();
}

export async function deleteLibrarySong(songId: string): Promise<void> {
  const db = await openDb();
  await txDelete(db, STORE_SONGS, songId);
  db.close();
}
