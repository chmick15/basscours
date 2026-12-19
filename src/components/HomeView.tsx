import { ArrowRight, BookOpen, GraduationCap, Music2 } from 'lucide-react';
import studioHero from '../assets/images/bass_cour_hero_1797688802832.jpg';
import { formatDurationSeconds } from '../features/pedagogy/courseModel';
import { GalluAvatar } from './GalluGuide';

interface HomeViewProps {
  completedObligatory: number;
  totalObligatory: number;
  measuredTotalSeconds: number;
  libraryCount: number;
  hasResumeTarget: boolean;
  onStartParcours: () => void;
  onOpenLibrary: () => void;
  onOpenPlayer: () => void;
  onOpenTour: () => void;
}

export function HomeView({
  completedObligatory,
  totalObligatory,
  measuredTotalSeconds,
  libraryCount,
  hasResumeTarget,
  onStartParcours,
  onOpenLibrary,
  onOpenPlayer,
  onOpenTour,
}: HomeViewProps) {
  const progressPct =
    totalObligatory > 0
      ? Math.round((completedObligatory / totalObligatory) * 100)
      : 0;

  return (
    <div className="space-y-10 pb-10">
      {/* Hero Split — Gallu & Bass Cours */}
      <section className="overflow-hidden rounded-2xl border border-[#2b253d] bg-[#161320]">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-stretch">
          <div className="flex flex-col justify-between p-8 sm:p-10 lg:p-12">
            <div>
              <div className="flex items-center gap-4">
                <GalluAvatar size="xl" pose="play" />
                <div>
                  <span className="font-['Outfit'] text-3xl font-bold tracking-tight text-white">
                    Bass Cours
                  </span>
                  <p className="mt-0.5 text-sm text-[#e3c28d]">
                    Avec Gallu · parcours basse guidé
                  </p>
                </div>
              </div>

              <h1 className="mt-8 font-['Outfit'] text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl [text-wrap:balance]">
                Apprenez la basse pas à pas, à votre vitesse.
              </h1>

              <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#c9c2d8]">
                Un parcours structuré sur 6 mois avec exercices interactifs à paliers BPM,
                les morceaux du cours prêts à importer et un lecteur complet regroupant
                accordeur micro, métronome avec décompte, vidéo synchronisée et mixeur.
              </p>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onStartParcours}
                className="inline-flex items-center gap-2 rounded-lg bg-[#663399] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#7b42b5] whitespace-nowrap"
              >
                {hasResumeTarget && completedObligatory > 0
                  ? 'Reprendre le parcours'
                  : 'Commencer le parcours'}
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onOpenTour}
                className="inline-flex items-center gap-2 rounded-lg border border-[#3a3154] bg-[#1e1a2b] px-5 py-3 text-sm font-medium text-[#ede9f5] transition-colors hover:border-[#8a4fd1] hover:text-white whitespace-nowrap"
              >
                Présentation des outils par Gallu
              </button>
            </div>
          </div>

          {/* Right: Atmospheric Studio Visual with measured scrim */}
          <div className="relative min-h-[260px] bg-[#0d0b12] lg:min-h-[420px]">
            <img
              src={studioHero}
              alt="Basse électrique et ampli à lampes dans le studio Bass Cours"
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161320]/85 via-[#161320]/20 to-transparent lg:bg-gradient-to-r lg:from-[#161320] lg:via-transparent lg:to-transparent"
              aria-hidden="true"
            />
          </div>
        </div>
      </section>

      {/* Real Local Progress Strip */}
      <section className="grid grid-cols-1 divide-y divide-[#2b253d] border-y border-[#2b253d] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-2 py-5 sm:px-6">
          <div className="text-xs text-[#a39bb8]">Parcours 6 mois · déclaré</div>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="font-['JetBrains_Mono'] text-2xl font-semibold text-white tabular-nums">
              {completedObligatory} / {totalObligatory}
            </span>
            <span className="text-xs text-[#8f86a8]">
              séances ({progressPct}%)
            </span>
          </div>
        </div>

        <div className="px-2 py-5 sm:px-6">
          <div className="text-xs text-[#a39bb8]">Temps de jeu · mesuré</div>
          <div className="mt-1.5 font-['JetBrains_Mono'] text-2xl font-semibold text-white tabular-nums">
            {formatDurationSeconds(measuredTotalSeconds)}
          </div>
        </div>

        <div className="px-2 py-5 sm:px-6">
          <div className="text-xs text-[#a39bb8]">Partitions enregistrées</div>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="font-['JetBrains_Mono'] text-2xl font-semibold text-white tabular-nums">
              {libraryCount}
            </span>
            <span className="text-xs text-[#8f86a8]">morceau(x) en local</span>
          </div>
        </div>
      </section>

      {/* 3 clean clickable destinations (zero clutter, zero duplicate guides) */}
      <section className="grid grid-cols-1 gap-8 md:grid-cols-3">
        <button
          type="button"
          onClick={onStartParcours}
          className="group border-b border-[#2b253d] pb-6 text-left transition-colors hover:border-[#8a4fd1]"
        >
          <GraduationCap className="h-5 w-5 text-[#c9a7eb]" />
          <h2 className="mt-3 font-['Outfit'] text-lg font-semibold text-white group-hover:text-[#e3d1f7]">
            01. Parcours
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#a39bb8]">
            26 semaines organisées en cours, exercices jouables avec paliers de
            vitesse cliquables et bilan d’auto-évaluation.
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenLibrary}
          className="group border-b border-[#2b253d] pb-6 text-left transition-colors hover:border-[#8a4fd1]"
        >
          <BookOpen className="h-5 w-5 text-[#e3c28d]" />
          <h2 className="mt-3 font-['Outfit'] text-lg font-semibold text-white group-hover:text-[#f3dec0]">
            02. Bibliothèque
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#a39bb8]">
            Classez vos morceaux par dossiers, styles ou favoris. Importez le
            pack HAR des 31 chansons du cours ou vos fichiers Guitar Pro.
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenPlayer}
          className="group border-b border-[#2b253d] pb-6 text-left transition-colors hover:border-[#8a4fd1]"
        >
          <Music2 className="h-5 w-5 text-[#c9a7eb]" />
          <h2 className="mt-3 font-['Outfit'] text-lg font-semibold text-white group-hover:text-[#e3d1f7]">
            03. Lecteur
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#a39bb8]">
            Partition synchronisée, accordeur micro, métronome avec décompte,
            boucle de mesure et mixeur multi-pistes réunis au même endroit.
          </p>
        </button>
      </section>
    </div>
  );
}
