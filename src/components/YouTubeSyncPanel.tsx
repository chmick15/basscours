import {
  ExternalLink,
  Link2,
  LocateFixed,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Youtube,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { parseYoutubeVideoId } from '../lib/songsterrHarParser';
import { SongYoutubeVideo } from '../lib/songsterrJson';

interface YouTubePlayerInstance {
  destroy(): void;
  loadVideoById(videoId: string, startSeconds?: number): void;
  cueVideoById(videoId: string, startSeconds?: number): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getPlayerState(): number;
  setPlaybackRate(rate: number): void;
  getAvailablePlaybackRates?(): number[];
}

interface YouTubeGlobal {
  Player: new (
    el: HTMLElement | string,
    opts: {
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (e: { data: number }) => void;
        onError?: () => void;
      };
    }
  ) => YouTubePlayerInstance;
}

declare global {
  interface Window {
    YT?: YouTubeGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      ytApiPromise = null;
      reject(new Error("Impossible de charger l'API YouTube."));
    };
    document.head.appendChild(script);
  });
  return ytApiPromise;
}

interface YouTubeSyncPanelProps {
  open: boolean;
  isOnline: boolean;
  songTitle: string;
  songArtist: string;
  videos: SongYoutubeVideo[];
  selectedVideoId: string;
  offsetSec: number;
  tabCurrentMs: number;
  isTabPlaying: boolean;
  playbackSpeed: number;
  synthMutedForYoutube: boolean;
  onSelectVideo: (videoId: string) => void;
  onAddCustomVideo: (video: SongYoutubeVideo) => void;
  onOffsetChange: (nextOffsetSec: number) => void;
  onToggleMuteSynth: () => void;
  onClose: () => void;
}

export function YouTubeSyncPanel({
  open,
  isOnline,
  songTitle,
  songArtist,
  videos,
  selectedVideoId,
  offsetSec,
  tabCurrentMs,
  isTabPlaying,
  playbackSpeed,
  synthMutedForYoutube,
  onSelectVideo,
  onAddCustomVideo,
  onOffsetChange,
  onToggleMuteSynth,
  onClose,
}: YouTubeSyncPanelProps) {
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YouTubePlayerInstance | null>(null);
  const readyRef = useRef(false);
  const lastLoadedVideoRef = useRef<string>('');
  const tabCurrentMsRef = useRef(tabCurrentMs);
  const offsetSecRef = useRef(offsetSec);
  const isTabPlayingRef = useRef(isTabPlaying);
  const playbackSpeedRef = useRef(playbackSpeed);

  const [ytReady, setYtReady] = useState(false);
  const [ytError, setYtError] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [expandedSize, setExpandedSize] = useState(false);

  useEffect(() => {
    tabCurrentMsRef.current = tabCurrentMs;
  }, [tabCurrentMs]);

  useEffect(() => {
    offsetSecRef.current = offsetSec;
  }, [offsetSec]);

  useEffect(() => {
    isTabPlayingRef.current = isTabPlaying;
  }, [isTabPlaying]);

  useEffect(() => {
    playbackSpeedRef.current = playbackSpeed;
  }, [playbackSpeed]);

  // Mount & manage YouTube IFrame player only when open + online + video selected
  useEffect(() => {
    if (!open || !isOnline || !selectedVideoId) {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore cleanup errors
        }
        playerRef.current = null;
        readyRef.current = false;
        lastLoadedVideoRef.current = '';
        setYtReady(false);
      }
      return;
    }

    let cancelled = false;
    setYtError('');

    void loadYouTubeIframeApi()
      .then(() => {
        if (cancelled || !playerContainerRef.current || !window.YT?.Player) return;

        if (playerRef.current && readyRef.current) {
          if (lastLoadedVideoRef.current !== selectedVideoId) {
            lastLoadedVideoRef.current = selectedVideoId;
            const targetSec = Math.max(0, tabCurrentMsRef.current / 1000 + offsetSecRef.current);
            if (isTabPlayingRef.current) {
              playerRef.current.loadVideoById(selectedVideoId, targetSec);
            } else {
              playerRef.current.cueVideoById(selectedVideoId, targetSec);
            }
          }
          return;
        }

        // Fresh mount inside container
        const mountEl = document.createElement('div');
        playerContainerRef.current.innerHTML = '';
        playerContainerRef.current.appendChild(mountEl);
        lastLoadedVideoRef.current = selectedVideoId;

        playerRef.current = new window.YT.Player(mountEl, {
          videoId: selectedVideoId,
          playerVars: {
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              readyRef.current = true;
              setYtReady(true);
              const player = playerRef.current;
              if (!player) return;
              const startSec = Math.max(0, tabCurrentMsRef.current / 1000 + offsetSecRef.current);
              player.seekTo(startSec, true);
              player.setPlaybackRate(Math.max(0.25, Math.min(2, playbackSpeedRef.current)));
              if (isTabPlayingRef.current) {
                player.playVideo();
              } else {
                player.pauseVideo();
              }
            },
            onError: () => {
              if (!cancelled) {
                setYtError("Cette vidéo ne peut pas être intégrée (essayez une autre version ci-dessous).");
              }
            },
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setYtError(err instanceof Error ? err.message : "Erreur d'initialisation YouTube.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, isOnline, selectedVideoId]);

  // Cleanup player on unmount
  useEffect(() => {
    return () => {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore
        }
        playerRef.current = null;
      }
    };
  }, []);

  // Sync play/pause & initial position with alphaTab
  useEffect(() => {
    const player = playerRef.current;
    if (!open || !isOnline || !player || !readyRef.current) return;
    try {
      const targetSec = Math.max(0, tabCurrentMsRef.current / 1000 + offsetSecRef.current);
      if (isTabPlaying) {
        player.seekTo(targetSec, true);
        player.playVideo();
      } else {
        player.pauseVideo();
      }
    } catch {
      // Ignore transient YT API errors
    }
  }, [open, isOnline, isTabPlaying, ytReady]);

  // Sync playback speed
  useEffect(() => {
    const player = playerRef.current;
    if (!open || !isOnline || !player || !readyRef.current) return;
    try {
      const clamped = Math.max(0.25, Math.min(2, playbackSpeed));
      const rates = player.getAvailablePlaybackRates?.() ?? [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
      const nearest = rates.reduce((prev, curr) =>
        Math.abs(curr - clamped) < Math.abs(prev - clamped) ? curr : prev
      );
      player.setPlaybackRate(nearest);
    } catch {
      // Ignore
    }
  }, [open, isOnline, playbackSpeed, ytReady]);

  // Drift & loop seek sync when tabCurrentMs advances or jumps
  useEffect(() => {
    const player = playerRef.current;
    if (!open || !isOnline || !player || !readyRef.current) return;
    try {
      const targetSec = Math.max(0, tabCurrentMs / 1000 + offsetSec);
      const ytSec = player.getCurrentTime?.() ?? 0;
      const drift = Math.abs(ytSec - targetSec);
      if (!isTabPlaying && drift > 0.5) {
        player.seekTo(targetSec, true);
      } else if (isTabPlaying && drift > 0.7) {
        player.seekTo(targetSec, true);
      }
    } catch {
      // Ignore
    }
  }, [open, isOnline, tabCurrentMs, offsetSec, isTabPlaying]);

  if (!open) return null;

  const searchQuery = encodeURIComponent(`${songArtist} ${songTitle} bass backing track`);
  const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${searchQuery}`;

  function handleAddCustomSubmit(e: React.FormEvent) {
    e.preventDefault();
    setUrlError('');
    const parsedId = parseYoutubeVideoId(customUrl);
    if (!parsedId) {
      setUrlError('Lien YouTube invalide. Collez une URL youtube.com, youtu.be ou un ID (11 caractères).');
      return;
    }
    onAddCustomVideo({
      videoId: parsedId,
      feature: 'alternative',
      label: `Perso (${parsedId.slice(0, 5)}…)`,
    });
    setCustomUrl('');
  }

  function handleCalibrateHere() {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    try {
      const ytSec = player.getCurrentTime();
      const tabSec = tabCurrentMsRef.current / 1000;
      const next = Math.round((ytSec - tabSec) * 10) / 10;
      onOffsetChange(Math.max(-30, Math.min(30, next)));
    } catch {
      // Ignore
    }
  }

  return (
    <section
      className="rounded-xl border border-[#2b253d] bg-[#161320] p-4"
      aria-label="Synchronisation vidéo YouTube"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b253d] pb-3">
        <div className="flex items-center gap-2">
          <Youtube className="h-4 w-4 text-red-400" />
          <h2 className="font-['Outfit'] text-sm font-semibold text-white">
            Vidéo YouTube synchronisée
          </h2>
          {videos.length > 0 && (
            <span className="text-[11px] text-[#8f86a8]">
              · {videos.length} lien(s) disponible(s)
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {selectedVideoId && isOnline && (
            <span
              className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                ytError
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : ytReady
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-[#2b253d] bg-[#0d0b12] text-[#a39bb8]'
              }`}
            >
              {ytError ? 'Erreur flux' : ytReady ? (isTabPlaying ? 'Synchro active' : 'Prêt') : 'Connexion…'}
            </span>
          )}
          {selectedVideoId && isOnline && (
            <button
              type="button"
              onClick={() => setExpandedSize((v) => !v)}
              className="rounded-md border border-[#2b253d] bg-[#1e1a2b] px-2.5 py-1 text-[11px] text-[#c6bed8] hover:text-white whitespace-nowrap"
            >
              {expandedSize ? 'Réduire' : 'Agrandir'}
            </button>
          )}
          {isOnline && (
            <a
              href={youtubeSearchUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2b253d] bg-[#1e1a2b] px-2.5 py-1 text-[11px] text-[#c6bed8] hover:text-white whitespace-nowrap"
            >
              <ExternalLink className="h-3 w-3" />
              Chercher
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#2b253d] p-1 text-[#8f86a8] hover:bg-[#1e1a2b] hover:text-white"
            aria-label="Fermer le panneau YouTube"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!isOnline ? (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2.5 text-xs text-amber-200">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>
            Pas de connexion Internet détectée. La lecture YouTube synchronisée reprendra automatiquement dès le retour du réseau.
          </span>
        </div>
      ) : (
        <div
          className={`mt-3 grid grid-cols-1 gap-3 ${
            expandedSize
              ? 'lg:grid-cols-[minmax(0,380px)_1fr]'
              : 'sm:grid-cols-[220px_1fr]'
          }`}
        >
          {/* Compact Video embed */}
          <div className="space-y-1.5">
            {selectedVideoId ? (
              <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-[#2b253d] bg-black">
                <div ref={playerContainerRef} className="h-full w-full [&>iframe]:h-full [&>iframe]:w-full" />
                {!ytReady && !ytError && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-[11px] text-[#b8b0cc]">
                    Chargement…
                  </div>
                )}
              </div>
            ) : (
              <div className="flex aspect-video w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#2b253d] bg-[#0d0b12]/70 p-3 text-center text-[11px] text-[#8f86a8]">
                <Youtube className="h-5 w-5 text-[#5c5375]" />
                <p>Aucune vidéo liée.</p>
              </div>
            )}
            {ytError && <p className="text-[11px] text-amber-300">{ytError}</p>}
          </div>

          {/* Controls */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="min-w-[200px] flex-1">
                <label className="mb-1 block text-[11px] text-[#8f86a8]">Version vidéo</label>
                <select
                  value={selectedVideoId}
                  onChange={(e) => onSelectVideo(e.target.value)}
                  className="w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] px-2.5 py-1.5 text-xs text-white focus:border-[#8a4fd1] focus:outline-none"
                >
                  {videos.length === 0 && <option value="">Aucune vidéo détectée</option>}
                  {videos.map((v) => (
                    <option key={v.videoId} value={v.videoId}>
                      {v.label} ({v.videoId})
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-4">
                <button
                  type="button"
                  onClick={onToggleMuteSynth}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    synthMutedForYoutube
                      ? 'border-[#8a4fd1] bg-[#663399] text-white'
                      : 'border-[#2b253d] bg-[#1e1a2b] text-[#ede9f5] hover:bg-[#2b253d]'
                  }`}
                  title="Couper le synthé interne pour jouer directement sur l'audio YouTube"
                >
                  {synthMutedForYoutube ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-[#c9a7eb]" />
                  )}
                  {synthMutedForYoutube ? 'Synthé coupé (YouTube seul)' : 'Couper le synthé'}
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-[#2b253d] bg-[#0d0b12]/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#c6bed8]">
                  Décalage synchro vidéo / tablature :{' '}
                  <strong className="font-mono text-white tabular-nums">
                    {offsetSec >= 0 ? `+${offsetSec.toFixed(1)}s` : `${offsetSec.toFixed(1)}s`}
                  </strong>
                </span>
                <div className="flex items-center gap-1">
                  {[-0.5, -0.1, 0, 0.1, 0.5].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() =>
                        onOffsetChange(
                          delta === 0
                            ? 0
                            : Math.max(-30, Math.min(30, Math.round((offsetSec + delta) * 10) / 10))
                        )
                      }
                      className="rounded border border-[#2b253d] bg-[#161320] px-2 py-0.5 font-mono text-[11px] text-[#c6bed8] hover:bg-[#2b253d] hover:text-white"
                    >
                      {delta === 0 ? '0' : delta > 0 ? `+${delta}` : `${delta}`}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={!ytReady}
                    onClick={handleCalibrateHere}
                    className="ml-1 inline-flex items-center gap-1 rounded border border-[#8a4fd1]/60 bg-[#663399]/20 px-2 py-0.5 text-[11px] font-medium text-[#e3d1f7] hover:bg-[#663399] hover:text-white disabled:opacity-40 whitespace-nowrap"
                    title="Calcule le décalage à partir de la position actuelle de la vidéo et de la tablature"
                  >
                    <LocateFixed className="h-3 w-3" />
                    Caler ici
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={-15}
                max={15}
                step={0.1}
                value={Math.max(-15, Math.min(15, offsetSec))}
                onChange={(e) => onOffsetChange(Math.round(Number(e.target.value) * 10) / 10)}
                className="w-full cursor-pointer accent-[#663399]"
                aria-label="Décalage vidéo YouTube en secondes"
              />
            </div>

            <form onSubmit={handleAddCustomSubmit} className="space-y-1.5">
              <label className="block text-[11px] text-[#8f86a8]">
                Ajouter ou remplacer par un autre lien YouTube
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Link2 className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#7c7396]" />
                  <input
                    type="text"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=... ou ID vidéo"
                    className="w-full rounded-lg border border-[#2b253d] bg-[#0d0b12] py-1.5 pl-8 pr-3 text-xs text-white placeholder-[#6d6487] focus:border-[#8a4fd1] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-[#663399] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7b42b5] whitespace-nowrap shrink-0"
                >
                  Lier
                </button>
              </div>
              {urlError && <p className="text-[11px] text-red-400">{urlError}</p>}
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
