import { SongsterrExportFile, SongsterrTrack, songsterrJsonToMusicXml } from './songsterrJson';

interface HarContent {
  text?: string;
  encoding?: string;
  mimeType?: string;
}

interface HarEntry {
  request?: {
    method?: string;
    url?: string;
  };
  response?: {
    status?: number;
    content?: HarContent;
  };
}

interface HarLog {
  log?: {
    pages?: Array<{ title?: string }>;
    entries?: HarEntry[];
  };
}

interface SongsterrMetaResponse {
  songId?: number;
  revisionId?: number;
  title?: string;
  artist?: string;
  tracks?: Array<{
    name?: string;
    instrument?: string;
    instrumentId?: number;
    tuning?: number[];
    volume?: number;
    balance?: number;
  }>;
}

export interface ParsedHarSongCandidate {
  id: string;
  songId?: number;
  revisionId?: number;
  title: string;
  artist: string;
  tempoBpm: number;
  trackCount: number;
  measureCount: number;
  hasBassTrack: boolean;
  bassTrackName?: string;
  bassTuning?: number[];
  sourceUrl?: string;
  songJson: SongsterrExportFile;
  musicXml: string;
}

function decodeHarText(content?: HarContent): string | null {
  if (!content?.text) return null;
  if (content.encoding === 'base64') {
    try {
      const bin = atob(content.text);
      const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
      return new TextDecoder('utf-8').decode(bytes);
    } catch {
      return null;
    }
  }
  return content.text;
}

function tryParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function titleFromSongsterrUrl(url?: string): { artist?: string; title?: string } {
  if (!url) return {};
  const match = url.match(/songsterr\.com\/a\/wsa\/([a-z0-9-]+?)(?:-tab|-bass-tab|-drum-tab)?-s\d+/i);
  if (!match) return {};
  const words = match[1].split('-').filter(Boolean);
  if (words.length < 2) return { title: words.join(' ') };
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  return {
    title: words.map(cap).join(' '),
  };
}

export function detectBassInfoFromTracks(tracks: SongsterrTrack[]): {
  hasBassTrack: boolean;
  bassTrackName?: string;
  bassTuning?: number[];
} {
  const bassTrack = tracks.find(
    (t) =>
      (t.instrumentId !== undefined && t.instrumentId >= 32 && t.instrumentId <= 39) ||
      /bass|basse|stingray|contrabass/i.test(`${t.instrument ?? ''} ${t.name ?? ''}`)
  );
  if (!bassTrack) return { hasBassTrack: false };
  return {
    hasBassTrack: true,
    bassTrackName: bassTrack.name || bassTrack.instrument,
    bassTuning: bassTrack.tuning,
  };
}

export function formatTuningLabel(tuning?: number[]): string {
  if (!tuning || tuning.length === 0) return 'Standard 4 cordes (E A D G)';
  const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const notes = [...tuning].reverse().map((m) => names[((m % 12) + 12) % 12]);
  return `${tuning.length} cordes (${notes.join(' ')})`;
}

export function parseSongsterrHar(rawInput: string, fallbackFileName = 'capture.har'): ParsedHarSongCandidate[] {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Le fichier importé est vide.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('Impossible de lire le fichier : JSON/HAR invalide.');
  }

  // Case A: Already a Bass_Cours / local-music-player Songsterr export JSON
  const direct = parsed as Partial<SongsterrExportFile>;
  if (direct?.format === 'local-music-player.songsterr-import' && Array.isArray(direct.tracks) && direct.tracks.length > 0) {
    const songJson = direct as SongsterrExportFile;
    const musicXml = songsterrJsonToMusicXml(songJson);
    const bassInfo = detectBassInfoFromTracks(songJson.tracks);
    const measureCount = Math.max(...songJson.tracks.map((t) => t.measures?.length ?? 0));
    return [
      {
        id: `direct-${Date.now()}`,
        songId: songJson.song?.songId,
        revisionId: songJson.song?.revisionId,
        title: songJson.song?.title || fallbackFileName.replace(/\.(json|har|txt)$/i, ''),
        artist: songJson.song?.artist || 'Artiste inconnu',
        tempoBpm: songJson.song?.tempoBpm || 120,
        trackCount: songJson.tracks.length,
        measureCount,
        hasBassTrack: bassInfo.hasBassTrack,
        bassTrackName: bassInfo.bassTrackName,
        bassTuning: bassInfo.bassTuning,
        sourceUrl: songJson.sourceUrl,
        songJson,
        musicXml,
      },
    ];
  }

  // Case B: HAR 1.2 traffic capture
  const har = parsed as HarLog;
  const entries = har?.log?.entries;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('Ce fichier ne contient aucune requête réseau HAR (log.entries introuvable).');
  }

  const metaBySongId = new Map<number, SongsterrMetaResponse>();
  const tracksByRevisionKey = new Map<
    string,
    {
      songId?: number;
      revisionId?: number;
      tracksByIndex: Map<number, SongsterrTrack>;
    }
  >();

  for (const entry of entries) {
    const url = entry.request?.url ?? '';
    const status = entry.response?.status ?? 0;
    if (status < 200 || status >= 400) continue;

    // 1. Songsterr Meta API: https://www.songsterr.com/api/meta/{songId}
    const metaMatch = url.match(/songsterr\.com\/api\/meta\/(\d+)(?:\?|$)/i);
    if (metaMatch) {
      const text = decodeHarText(entry.response?.content);
      const meta = tryParseJson<SongsterrMetaResponse>(text);
      if (meta && (meta.title || meta.tracks)) {
        const sid = Number(meta.songId ?? metaMatch[1]);
        metaBySongId.set(sid, meta);
      }
      continue;
    }

    // 2. Songsterr Track JSONs on CloudFront / CDN: .../97/10780445/.../4.json
    const trackUrlMatch = url.match(/\/(\d+)\/(\d+)\/[^?#]+\/(\d+)\.json(?:\?|$)/i);
    if (trackUrlMatch || (url.includes('cloudfront.net') && /\/\d+\.json(?:\?|$)/i.test(url))) {
      const text = decodeHarText(entry.response?.content);
      const trackData = tryParseJson<SongsterrTrack & { songId?: number; revisionId?: number; partId?: number }>(text);
      if (!trackData || !Array.isArray(trackData.measures)) continue;

      const songId = trackData.songId ?? (trackUrlMatch ? Number(trackUrlMatch[1]) : undefined);
      const revisionId = trackData.revisionId ?? (trackUrlMatch ? Number(trackUrlMatch[2]) : undefined);
      const idxMatch = url.match(/\/(\d+)\.json(?:\?|$)/i);
      const trackIdx = idxMatch ? Number(idxMatch[1]) : trackData.partId ?? 0;
      const groupKey = `${songId ?? 'unknown'}:${revisionId ?? 'latest'}`;

      let bucket = tracksByRevisionKey.get(groupKey);
      if (!bucket) {
        bucket = {
          songId,
          revisionId,
          tracksByIndex: new Map<number, SongsterrTrack>(),
        };
        tracksByRevisionKey.set(groupKey, bucket);
      }
      bucket.tracksByIndex.set(trackIdx, trackData);
    }
  }

  if (tracksByRevisionKey.size === 0) {
    throw new Error(
      "Aucune piste Songsterr (*.json avec mesures) trouvée dans ce HAR. Assurez-vous d'avoir ouvert un morceau sur Songsterr pendant l'enregistrement avec « Enregistrer le contenu »."
    );
  }

  const pageUrl = har.log?.pages?.[0]?.title;
  const fallbackFromUrl = titleFromSongsterrUrl(pageUrl);
  const candidates: ParsedHarSongCandidate[] = [];

  for (const [key, bucket] of tracksByRevisionKey.entries()) {
    const sortedTracks = [...bucket.tracksByIndex.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, tr]) => tr);

    if (sortedTracks.length === 0) continue;

    const meta = bucket.songId !== undefined ? metaBySongId.get(bucket.songId) : undefined;
    const tempoFromAutomation = sortedTracks
      .flatMap((t) => t.automations?.tempo ?? [])
      .find((item) => typeof item.bpm === 'number' && item.bpm > 10)?.bpm;
    const tempoBpm = Math.round(tempoFromAutomation || 120);
    const firstSig =
      sortedTracks.flatMap((t) => t.measures ?? []).find((m) => Array.isArray(m.signature))?.signature ?? [4, 4];

    const title = meta?.title?.trim() || fallbackFromUrl.title || fallbackFileName.replace(/\.(har|txt|json)$/i, '');
    const artist = meta?.artist?.trim() || fallbackFromUrl.artist || 'Artiste Songsterr';

    const songJson: SongsterrExportFile = {
      format: 'local-music-player.songsterr-import',
      version: 1,
      capturedAt: new Date().toISOString(),
      sourceUrl: pageUrl,
      song: {
        songId: bucket.songId,
        revisionId: bucket.revisionId,
        title,
        artist,
        tempoBpm,
        timeSignature: firstSig,
      },
      tracks: sortedTracks.map((t, i) => ({
        name: t.name ?? meta?.tracks?.[i]?.name ?? `Piste ${i + 1}`,
        instrument: t.instrument ?? meta?.tracks?.[i]?.instrument,
        instrumentId: t.instrumentId ?? meta?.tracks?.[i]?.instrumentId,
        volume: t.volume ?? meta?.tracks?.[i]?.volume ?? 1,
        balance: t.balance ?? meta?.tracks?.[i]?.balance ?? 0,
        tuning: t.tuning ?? meta?.tracks?.[i]?.tuning,
        frets: t.frets,
        strings: t.strings,
        automations: t.automations,
        measures: t.measures,
      })),
    };

    const musicXml = songsterrJsonToMusicXml(songJson);
    const bassInfo = detectBassInfoFromTracks(songJson.tracks);
    const measureCount = Math.max(...songJson.tracks.map((t) => t.measures?.length ?? 0));

    candidates.push({
      id: `har-${key}-${candidates.length}`,
      songId: bucket.songId,
      revisionId: bucket.revisionId,
      title,
      artist,
      tempoBpm,
      trackCount: songJson.tracks.length,
      measureCount,
      hasBassTrack: bassInfo.hasBassTrack,
      bassTrackName: bassInfo.bassTrackName,
      bassTuning: bassInfo.bassTuning,
      sourceUrl: pageUrl,
      songJson,
      musicXml,
    });
  }

  return candidates;
}

/**
 * Generates a lightweight browser console / Tampermonkey recorder script
 * that intercepts Songsterr API + CloudFront track traffic and downloads a valid HAR 1.2 file
 * directly importable into Bass_Cours.
 */
export function generateSongsterrHarRecorderScript(): string {
  return `// ==UserScript==
// @name         Bass_Cours — Enregistreur HAR Songsterr
// @namespace    https://basscours.studio/
// @version      1.0
// @description  Enregistre le trafic Songsterr en HAR pour l'importer dans Bass_Cours
// @match        https://www.songsterr.com/*
// @grant        none
// ==/UserScript==

(function () {
  if (window.__bassCoursHarRecorder) {
    alert('Enregistreur Bass_Cours déjà actif sur cette page !');
    return;
  }
  window.__bassCoursHarRecorder = true;

  const entries = [];
  const seenUrls = new Set();

  function recordEntry(url, status, mimeType, text) {
    if (!url || !text) return;
    const isRelevant =
      url.includes('/api/meta/') ||
      (url.includes('cloudfront.net') && /\\/\\d+\\.json(\\?|$)/i.test(url)) ||
      /\\/\\d+\\.json(\\?|$)/i.test(url);
    if (!isRelevant || seenUrls.has(url)) return;
    seenUrls.add(url);

    entries.push({
      startedDateTime: new Date().toISOString(),
      request: { method: 'GET', url: String(url) },
      response: {
        status: status || 200,
        content: {
          size: text.length,
          mimeType: mimeType || 'application/json',
          text: text
        }
      }
    });
    updateBadge();
  }

  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args);
    try {
      const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || res.url;
      const clone = res.clone();
      const ct = clone.headers.get('content-type') || '';
      if (ct.includes('json') || url.includes('/api/meta/') || url.includes('.json')) {
        clone.text().then((txt) => recordEntry(url, res.status, ct, txt)).catch(() => {});
      }
    } catch {}
    return res;
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__bcUrl = url;
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', function () {
      try {
        if (this.__bcUrl && typeof this.responseText === 'string') {
          recordEntry(this.__bcUrl, this.status, this.getResponseHeader('content-type') || 'application/json', this.responseText);
        }
      } catch {}
    });
    return origSend.apply(this, arguments);
  };

  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:999999;background:#0f172a;color:#f8fafc;border:1px solid #84cc16;border-radius:12px;padding:10px 14px;font-family:system-ui,sans-serif;font-size:12px;display:flex;align-items:center;gap:10px;box-shadow:0 12px 30px rgba(0,0,0,0.45);';
  const label = document.createElement('span');
  const btn = document.createElement('button');
  btn.textContent = 'Exporter HAR Bass_Cours';
  btn.style.cssText = 'background:#a3e635;color:#090d14;border:none;border-radius:8px;padding:6px 10px;font-weight:700;cursor:pointer;';
  btn.onclick = () => {
    const har = {
      log: {
        version: '1.2',
        creator: { name: 'Bass_Cours Pollito Recorder', version: '1.0' },
        pages: [{ startedDateTime: new Date().toISOString(), id: 'page_1', title: location.href }],
        entries
      }
    };
    const slug = (document.title || 'songsterr-capture').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48);
    const blob = new Blob([JSON.stringify(har, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = slug + '.har';
    a.click();
  };
  bar.appendChild(label);
  bar.appendChild(btn);
  document.body.appendChild(bar);

  function updateBadge() {
    label.textContent = 'Bass_Cours Capture · ' + entries.length + ' flux';
  }
  updateBadge();
})();`;
}
