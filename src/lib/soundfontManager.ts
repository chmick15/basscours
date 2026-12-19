export type SoundFontProfileId = 'fast' | 'studio_hd' | 'custom';

export interface SoundFontMeta {
  id: SoundFontProfileId;
  label: string;
  sizeBytes: number;
  updatedAt: number;
}

interface StoredSoundFontRecord {
  id: 'studio_hd' | 'custom';
  label: string;
  sizeBytes: number;
  updatedAt: number;
  data: ArrayBuffer;
}

const SF_DB_NAME = 'basscours_soundfont_cache_v1';
const SF_DB_VERSION = 1;
const SF_STORE_NAME = 'soundfonts';
const LS_SF_PREF_KEY = 'basscours_soundfont_pref_v1';

// Verified CORS-enabled public SoundFont mirrors (RIFF/sfbk)
// FluidR3Mono_GM.sf3 has open filter cutoff (13500c) and does not depend on SF2 modulators missing in TinySoundFont.
const STUDIO_HD_CANDIDATES: Array<{ url: string; label: string }> = [
  {
    url: 'https://raw.githubusercontent.com/musescore/MuseScore/v3.6.2/share/sound/FluidR3Mono_GM.sf3',
    label: 'FluidR3 Studio HD (23 Mo)',
  },
  {
    url: 'https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/main/GeneralUser-GS.sf2',
    label: 'GeneralUser GS Studio HD (31 Mo)',
  },
];

export function getSavedSoundFontPreference(): SoundFontProfileId {
  try {
    const val = localStorage.getItem(LS_SF_PREF_KEY);
    if (val === 'fast' || val === 'studio_hd' || val === 'custom') {
      return val;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'fast';
}

export function saveSoundFontPreference(profile: SoundFontProfileId): void {
  try {
    localStorage.setItem(LS_SF_PREF_KEY, profile);
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Validates that a binary payload is genuinely a SoundFont 2 / 3 RIFF ('RIFF....sfbk')
 * before passing it to alphaTab, preventing HTML fallback/corrupt data crashes.
 */
export function validateSoundFontBytes(bytes: Uint8Array): void {
  if (!bytes || bytes.byteLength < 1024) {
    throw new Error('Fichier SoundFont trop petit ou vide.');
  }
  const riff =
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46; // F
  const sfbk =
    bytes[8] === 0x73 && // s
    bytes[9] === 0x66 && // f
    bytes[10] === 0x62 && // b
    bytes[11] === 0x6b; // k

  if (!riff || !sfbk) {
    throw new Error('Fichier invalide : signature SoundFont (RIFF/sfbk) absente.');
  }
}

function openSoundFontDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible dans ce navigateur.'));
      return;
    }
    const req = indexedDB.open(SF_DB_NAME, SF_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SF_STORE_NAME)) {
        db.createObjectStore(SF_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Erreur ouverture cache SoundFont'));
  });
}

async function readStoredSoundFont(
  id: 'studio_hd' | 'custom'
): Promise<StoredSoundFontRecord | null> {
  try {
    const db = await openSoundFontDb();
    return await new Promise<StoredSoundFontRecord | null>((resolve, reject) => {
      const tx = db.transaction(SF_STORE_NAME, 'readonly');
      const req = tx.objectStore(SF_STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredSoundFontRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

async function writeStoredSoundFont(record: StoredSoundFontRecord): Promise<void> {
  const db = await openSoundFontDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SF_STORE_NAME, 'readwrite');
    tx.objectStore(SF_STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Impossible de sauvegarder la SoundFont en cache.'));
    };
  });
}

export async function removeStoredSoundFont(id: 'studio_hd' | 'custom'): Promise<void> {
  try {
    const db = await openSoundFontDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SF_STORE_NAME, 'readwrite');
      tx.objectStore(SF_STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function getCachedSoundFontStatus(): Promise<{
  studioHd: SoundFontMeta | null;
  custom: SoundFontMeta | null;
}> {
  const [studio, custom] = await Promise.all([
    readStoredSoundFont('studio_hd'),
    readStoredSoundFont('custom'),
  ]);
  const studioValid = studio && !studio.label.startsWith('GeneralUser GS');
  if (studio && !studioValid) {
    void removeStoredSoundFont('studio_hd');
  }
  return {
    studioHd: studioValid
      ? {
          id: 'studio_hd',
          label: studio.label,
          sizeBytes: studio.sizeBytes,
          updatedAt: studio.updatedAt,
        }
      : null,
    custom: custom
      ? {
          id: 'custom',
          label: custom.label,
          sizeBytes: custom.sizeBytes,
          updatedAt: custom.updatedAt,
        }
      : null,
  };
}

export async function loadCachedSoundFontBytes(
  id: 'studio_hd' | 'custom'
): Promise<{ bytes: Uint8Array; meta: SoundFontMeta } | null> {
  const record = await readStoredSoundFont(id);
  if (!record || !record.data) return null;
  if (id === 'studio_hd' && record.label.startsWith('GeneralUser GS')) {
    await removeStoredSoundFont('studio_hd');
    return null;
  }
  const bytes = new Uint8Array(record.data);
  try {
    validateSoundFontBytes(bytes);
  } catch {
    await removeStoredSoundFont(id);
    return null;
  }
  return {
    bytes,
    meta: {
      id,
      label: record.label,
      sizeBytes: record.sizeBytes,
      updatedAt: record.updatedAt,
    },
  };
}

export async function saveCustomSoundFontFile(
  file: File
): Promise<{ bytes: Uint8Array; meta: SoundFontMeta }> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.sf2') && !lower.endsWith('.sf3')) {
    throw new Error('Format non supporté. Choisissez un fichier .sf2 ou .sf3.');
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  validateSoundFontBytes(bytes);

  const label = file.name.replace(/\.(sf2|sf3)$/i, '');
  const record: StoredSoundFontRecord = {
    id: 'custom',
    label,
    sizeBytes: bytes.byteLength,
    updatedAt: Date.now(),
    data: buffer,
  };
  await writeStoredSoundFont(record);

  return {
    bytes,
    meta: {
      id: 'custom',
      label,
      sizeBytes: bytes.byteLength,
      updatedAt: record.updatedAt,
    },
  };
}

async function fetchSoundFontWithProgress(
  url: string,
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<Uint8Array> {
  const response = await fetch(url, { signal, mode: 'cors' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const contentLengthHeader = response.headers.get('content-length');
  const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;

  if (!response.body) {
    const buf = await response.arrayBuffer();
    onProgress(100);
    return new Uint8Array(buf);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      if (totalBytes > 0) {
        onProgress(Math.min(99, Math.round((received / totalBytes) * 100)));
      }
    }
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  onProgress(100);
  return merged;
}

/**
 * Fetches and caches the Studio HD SoundFont with fallback mirrors and RIFF/sfbk validation.
 */
export async function fetchAndCacheStudioHdSoundFont(
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; meta: SoundFontMeta }> {
  const cached = await loadCachedSoundFontBytes('studio_hd');
  if (cached) {
    onProgress(100);
    return cached;
  }

  let lastError: unknown = null;
  for (const candidate of STUDIO_HD_CANDIDATES) {
    if (signal?.aborted) {
      throw new DOMException('Chargement annulé', 'AbortError');
    }
    try {
      onProgress(0);
      const bytes = await fetchSoundFontWithProgress(candidate.url, onProgress, signal);
      validateSoundFontBytes(bytes);

      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
      ) as ArrayBuffer;
      const record: StoredSoundFontRecord = {
        id: 'studio_hd',
        label: candidate.label,
        sizeBytes: bytes.byteLength,
        updatedAt: Date.now(),
        data: buffer,
      };
      // Cache silently (even if quota is tight, playback still works for current session)
      try {
        await writeStoredSoundFont(record);
      } catch {
        // Ignore quota exceeded
      }

      return {
        bytes,
        meta: {
          id: 'studio_hd',
          label: candidate.label,
          sizeBytes: bytes.byteLength,
          updatedAt: record.updatedAt,
        },
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      lastError = err;
    }
  }

  throw new Error(
    lastError instanceof Error
      ? `Impossible de télécharger Studio HD (${lastError.message}). Le mode Rapide reste actif.`
      : 'Impossible de télécharger Studio HD. Le mode Rapide reste actif.'
  );
}

export async function fetchValidatedLocalSoundFont(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`SoundFont locale introuvable (${res.status}).`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  validateSoundFontBytes(bytes);
  return bytes;
}

export function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} Mo`;
}
