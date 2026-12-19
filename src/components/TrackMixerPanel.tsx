import * as alphaTab from '@coderline/alphatab';
import { Download, Eye, EyeOff, FolderUp, Loader2, Sliders, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  ClefChoice,
  DisplayMode,
  getProgramLabel,
  getRoleLabel,
  GM_PRESETS,
  TrackAdaptationConfig,
} from '../lib/instrumentAdapter';
import { MASTERING_PRESET_INFO, MasteringPreset } from '../lib/audioMastering';
import { formatMegabytes, SoundFontMeta, SoundFontProfileId } from '../lib/soundfontManager';

interface TrackMixerPanelProps {
  tracks: alphaTab.model.Track[];
  configs: Record<number, TrackAdaptationConfig>;
  visibleTrackIndexes: number[];
  focusTrackIndex: number;
  masterVolume: number;
  masteringPreset: MasteringPreset;
  activeSoundFont?: SoundFontProfileId;
  soundFontLoadingProfile?: SoundFontProfileId | null;
  soundFontDownloadPercent?: number | null;
  cachedStudioHdMeta?: SoundFontMeta | null;
  cachedCustomMeta?: SoundFontMeta | null;
  soundFontStatusMessage?: string;
  onSelectSoundFontProfile?: (profile: SoundFontProfileId) => void;
  onCancelSoundFontLoad?: () => void;
  onImportCustomSoundFont?: (file: File) => void;
  onMasteringPresetChange: (preset: MasteringPreset) => void;
  onMasterVolumeChange: (volume: number) => void;
  onToggleTrackVisible: (trackIndex: number) => void;
  onSelectFocusTrack: (trackIndex: number) => void;
  onUpdateTrackConfig: (trackIndex: number, patch: Partial<TrackAdaptationConfig>, reRenderScore: boolean) => void;
  onClose?: () => void;
}

export function TrackMixerPanel({
  tracks,
  configs,
  visibleTrackIndexes,
  focusTrackIndex,
  masterVolume,
  masteringPreset,
  activeSoundFont = 'fast',
  soundFontLoadingProfile = null,
  soundFontDownloadPercent = null,
  cachedStudioHdMeta = null,
  cachedCustomMeta = null,
  soundFontStatusMessage = '',
  onSelectSoundFontProfile,
  onCancelSoundFontLoad,
  onImportCustomSoundFont,
  onMasteringPresetChange,
  onMasterVolumeChange,
  onToggleTrackVisible,
  onSelectFocusTrack,
  onUpdateTrackConfig,
  onClose,
}: TrackMixerPanelProps) {
  const [expandedTrack, setExpandedTrack] = useState<number | null>(null);
  const customSfInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <aside className="flex flex-col gap-4">
      <section className="rounded-xl border border-[#2b253d] bg-[#161320] p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-['Outfit'] text-sm font-semibold text-white">
            Mixeur & Pistes
          </h2>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-[#a39bb8] tabular-nums">
              {visibleTrackIndexes.length}/{tracks.length}
            </span>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-[#2b253d] p-1 text-[#a39bb8] hover:text-white"
                aria-label="Fermer le mixeur"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Mastering Studio Audio (EQ, compression, présence basse) */}
        <div className="mt-4">
          <span className="mb-1.5 block text-[11px] font-medium text-[#a39bb8]">
            Rendu Audio Studio
          </span>
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#2b253d] bg-[#0d0b12]/70 p-1">
            {(
              [
                ['songsterr', 'Songsterr'],
                ['bass_focus', 'Focus Basse'],
                ['natural', 'Naturel'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onMasteringPresetChange(key)}
                aria-pressed={masteringPreset === key}
                className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  masteringPreset === key
                    ? 'bg-[#663399] text-white font-semibold'
                    : 'text-[#a39bb8] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-[#8f86a8]">
            {MASTERING_PRESET_INFO[masteringPreset].description}
          </p>
        </div>

        {/* Qualité SoundFont (Rapide 1 Mo / Studio HD / Import .sf2/.sf3) */}
        {onSelectSoundFontProfile && (
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#a39bb8]">
              <Sparkles className="h-3 w-3 text-[#c9a7eb]" />
              Banque d&apos;instruments
            </span>
            <button
              type="button"
              disabled={soundFontLoadingProfile !== null || !onImportCustomSoundFont}
              onClick={() => customSfInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-[#2b253d] bg-[#0d0b12]/80 px-2 py-0.5 text-[10px] font-medium text-[#c9a7eb] hover:border-[#663399] hover:text-white disabled:opacity-40"
              title="Importer une SoundFont .sf2 ou .sf3 depuis votre ordinateur"
            >
              <FolderUp className="h-3 w-3" />
              Importer .sf2/.sf3
            </button>
            <input
              ref={customSfInputRef}
              type="file"
              accept=".sf2,.sf3"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file && onImportCustomSoundFont) onImportCustomSoundFont(file);
                e.currentTarget.value = '';
              }}
            />
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#2b253d] bg-[#0d0b12]/70 p-1">
            <button
              type="button"
              disabled={soundFontLoadingProfile !== null}
              onClick={() => onSelectSoundFontProfile('fast')}
              aria-pressed={activeSoundFont === 'fast'}
              className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                activeSoundFont === 'fast'
                  ? 'bg-[#663399] text-white font-semibold'
                  : 'text-[#a39bb8] hover:text-white'
              } disabled:opacity-60`}
              title="SoundFont intégrée (955 Ko) — démarrage instantané"
            >
              Rapide
            </button>

            <button
              type="button"
              disabled={soundFontLoadingProfile !== null}
              onClick={() => onSelectSoundFontProfile('studio_hd')}
              aria-pressed={activeSoundFont === 'studio_hd'}
              className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                activeSoundFont === 'studio_hd'
                  ? 'bg-[#663399] text-white font-semibold'
                  : 'text-[#a39bb8] hover:text-white'
              } disabled:opacity-60`}
              title={
                cachedStudioHdMeta
                  ? `${cachedStudioHdMeta.label} en cache local`
                  : 'Télécharger FluidR3 Studio HD (~23 Mo, mis en cache 1 seule fois)'
              }
            >
              {soundFontLoadingProfile === 'studio_hd' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : !cachedStudioHdMeta ? (
                <Download className="h-3 w-3" />
              ) : null}
              Studio HD
            </button>

            <button
              type="button"
              disabled={soundFontLoadingProfile !== null || !cachedCustomMeta}
              onClick={() => onSelectSoundFontProfile('custom')}
              aria-pressed={activeSoundFont === 'custom'}
              className={`truncate rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                activeSoundFont === 'custom'
                  ? 'bg-[#663399] text-white font-semibold'
                  : cachedCustomMeta
                  ? 'text-[#a39bb8] hover:text-white'
                  : 'text-[#5c5375] cursor-not-allowed'
              }`}
              title={
                cachedCustomMeta
                  ? `${cachedCustomMeta.label} (${formatMegabytes(cachedCustomMeta.sizeBytes)})`
                  : 'Importez d’abord un fichier .sf2 ou .sf3'
              }
            >
              {cachedCustomMeta ? 'Perso' : 'Aucune'}
            </button>
          </div>

          {soundFontLoadingProfile !== null && (
            <div className="mt-2 rounded-lg border border-[#2b253d] bg-[#0d0b12]/80 p-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#e3d1f7]">
                <span className="truncate">
                  {soundFontDownloadPercent !== null
                    ? `Téléchargement Studio HD… ${soundFontDownloadPercent}%`
                    : 'Chargement de la banque HD…'}
                </span>
                <button
                  type="button"
                  onClick={() => onCancelSoundFontLoad?.()}
                  className="shrink-0 text-[10px] font-semibold text-red-300 hover:text-red-200"
                >
                  Annuler
                </button>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#2b253d]">
                <div
                  className="h-full bg-[#8a4fd1] transition-all duration-150"
                  style={{ width: `${soundFontDownloadPercent ?? 18}%` }}
                />
              </div>
            </div>
          )}

          {soundFontStatusMessage && (
            <p className="mt-1.5 text-[11px] text-[#8f86a8]">{soundFontStatusMessage}</p>
          )}
        </div>
        )}

        {/* Master Volume */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#c9a7eb]">
              <Volume2 className="h-3.5 w-3.5" />
              Volume général
            </span>
            <span className="font-mono font-semibold text-white tabular-nums">
              {Math.round(masterVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.02"
            value={masterVolume}
            onChange={(e) => onMasterVolumeChange(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer accent-[#663399]"
            aria-label="Volume général"
          />
        </div>
      </section>

      <section className="rounded-xl border border-[#2b253d] bg-[#161320] p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-['Outfit'] text-sm font-semibold text-white">Pistes audio</h3>
          <span className="text-[11px] text-[#8f86a8]">Œil = partition · M/S = son</span>
        </div>

        {tracks.length === 0 ? (
          <p className="text-xs text-[#8f86a8]">Aucune piste chargée.</p>
        ) : (
          <div className="divide-y divide-[#2b253d]">
            {tracks.map((track) => {
              const cfg = configs[track.index];
              if (!cfg) return null;
              const isVisible = visibleTrackIndexes.includes(track.index);
              const isFocused = focusTrackIndex === track.index;
              const isExpanded = expandedTrack === track.index;
              const isPercussion = Boolean(track.staves[0]?.isPercussion || cfg.role === 'drums');

              return (
                <div key={track.index} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectFocusTrack(track.index)}
                      className="min-w-0 flex-1 text-left"
                      title="Suivre cette piste sur le manche de basse"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-[#7c7396] tabular-nums">
                          {String(track.index + 1).padStart(2, '0')}
                        </span>
                        <span
                          className={`truncate text-xs font-semibold ${
                            isFocused ? 'text-[#c9a7eb]' : 'text-[#ede9f5]'
                          }`}
                        >
                          {track.name}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#8f86a8]">
                        <span>{getRoleLabel(cfg.role)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{getProgramLabel(cfg.program, isPercussion)}</span>
                        {isFocused && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-[#c9a7eb]">Focus manche</span>
                          </>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleTrackVisible(track.index)}
                        aria-pressed={isVisible}
                        title={isVisible ? 'Masquer de la partition' : 'Afficher sur la partition'}
                        className={`rounded-md border p-1.5 transition-colors ${
                          isVisible
                            ? 'border-[#8a4fd1] bg-[#663399]/25 text-[#e3d1f7]'
                            : 'border-[#2b253d] bg-[#1e1a2b] text-[#8f86a8] hover:text-white'
                        }`}
                      >
                        {isVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateTrackConfig(track.index, { muted: !cfg.muted }, false)
                        }
                        aria-pressed={cfg.muted}
                        title="Couper cette piste (Mute)"
                        className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                          cfg.muted
                            ? 'border-red-500/60 bg-red-500/20 text-red-300'
                            : 'border-[#2b253d] bg-[#1e1a2b] text-[#b8b0cc] hover:text-white'
                        }`}
                      >
                        M
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateTrackConfig(track.index, { solo: !cfg.solo }, false)
                        }
                        aria-pressed={cfg.solo}
                        title="Écouter uniquement cette piste (Solo)"
                        className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                          cfg.solo
                            ? 'border-amber-400/60 bg-amber-400/20 text-amber-300'
                            : 'border-[#2b253d] bg-[#1e1a2b] text-[#b8b0cc] hover:text-white'
                        }`}
                      >
                        S
                      </button>

                      <button
                        type="button"
                        onClick={() => setExpandedTrack(isExpanded ? null : track.index)}
                        aria-expanded={isExpanded}
                        title="Régler clef, tablature et instrument"
                        className={`rounded-md border p-1.5 transition-colors ${
                          isExpanded
                            ? 'border-[#8a4fd1] bg-[#663399] text-white'
                            : 'border-[#2b253d] bg-[#1e1a2b] text-[#8f86a8] hover:text-white'
                        }`}
                      >
                        <Sliders className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 flex items-center gap-2">
                    {cfg.muted ? (
                      <VolumeX className="h-3.5 w-3.5 shrink-0 text-[#7c7396]" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#a39bb8]" />
                    )}
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={cfg.volume}
                      onChange={(e) =>
                        onUpdateTrackConfig(track.index, { volume: Number(e.target.value) }, false)
                      }
                      className="h-1 flex-1 cursor-pointer accent-[#663399]"
                      aria-label={`Volume ${track.name}`}
                    />
                    <span className="w-8 text-right font-mono text-[11px] text-[#a39bb8] tabular-nums">
                      {Math.round(cfg.volume * 100)}%
                    </span>
                  </div>

                  {isExpanded && !isPercussion && (
                    <div className="mt-3 space-y-2.5 rounded-lg border border-[#2b253d] bg-[#0d0b12]/80 p-3 text-xs">
                      <div>
                        <label className="mb-1 block text-[11px] text-[#a39bb8]">Clef de lecture</label>
                        <select
                          value={cfg.clefChoice}
                          onChange={(e) =>
                            onUpdateTrackConfig(
                              track.index,
                              { clefChoice: e.target.value as ClefChoice },
                              true
                            )
                          }
                          className="w-full rounded-md border border-[#2b253d] bg-[#161320] px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="auto">
                            Automatique ({cfg.role === 'bass' || cfg.role === 'piano_lh' ? 'Clef de Fa' : 'Clef de Sol'})
                          </option>
                          <option value="F4">Clef de Fa (F4)</option>
                          <option value="G2">Clef de Sol (G2)</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-[#a39bb8]">Affichage</label>
                        <select
                          value={cfg.displayMode}
                          onChange={(e) =>
                            onUpdateTrackConfig(
                              track.index,
                              { displayMode: e.target.value as DisplayMode },
                              true
                            )
                          }
                          className="w-full rounded-md border border-[#2b253d] bg-[#161320] px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="both">Partition + Tablature</option>
                          <option value="standard">Partition seule</option>
                          <option value="tab">Tablature seule</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-[#a39bb8]">Instrument SoundFont</label>
                        <select
                          value={cfg.program}
                          onChange={(e) =>
                            onUpdateTrackConfig(
                              track.index,
                              { program: Number(e.target.value) },
                              true
                            )
                          }
                          className="w-full rounded-md border border-[#2b253d] bg-[#161320] px-2.5 py-1.5 text-xs text-white"
                        >
                          {GM_PRESETS.map((preset) => (
                            <option key={preset.program} value={preset.program}>
                              {preset.category} · {preset.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );
}
