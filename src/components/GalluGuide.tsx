import { ArrowRight, BookOpen, Gauge, GraduationCap, Music2, X } from 'lucide-react';
import { useState } from 'react';
import galluMascot from '../assets/images/gallu_character_1797694147077.jpg';
import galluBassPlay from '../assets/images/gallu_bass_play_1797695005470.jpg';
import galluBassCoach from '../assets/images/gallu_bass_coach_1797695005475.jpg';

export { galluMascot, galluBassPlay, galluBassCoach };

export type GalluPose = 'default' | 'play' | 'coach';

const POSE_SRC: Record<GalluPose, string> = {
  default: galluMascot,
  play: galluBassPlay,
  coach: galluBassCoach,
};

interface GalluAvatarProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  pose?: GalluPose;
  className?: string;
}

export function GalluAvatar({ size = 'md', pose = 'default', className = '' }: GalluAvatarProps) {
  const dims =
    size === 'sm'
      ? 'h-8 w-8 rounded-lg'
      : size === 'lg'
      ? 'h-16 w-16 rounded-xl'
      : size === 'xl'
      ? 'h-24 w-24 rounded-2xl'
      : 'h-11 w-11 rounded-xl';
  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-[#3f355c] bg-[#161320] ${dims} ${className}`}
    >
      <img
        src={POSE_SRC[pose]}
        alt="Gallu, guide de Bass Cours avec sa basse"
        className="h-full w-full object-cover object-center"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}

interface GalluTipProps {
  title?: string;
  message: string;
  pose?: GalluPose;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}

export function GalluTip({
  title = 'Gallu',
  message,
  pose = 'coach',
  actionLabel,
  onAction,
  compact = false,
}: GalluTipProps) {
  return (
    <div
      className={`flex items-start gap-3 rounded-xl border border-[#2b253d] bg-[#1b1628] ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      <GalluAvatar size={compact ? 'sm' : 'md'} pose={pose} />
      <div className="min-w-0 flex-1">
        <div className="font-['Outfit'] text-xs font-semibold text-[#e8dcf7]">{title}</div>
        <p className="mt-0.5 text-xs leading-relaxed text-[#cfc8df]">{message}</p>
        {actionLabel && onAction && (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={onAction}
              className="inline-flex items-center gap-1 rounded-md bg-[#663399] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#7b42b5] whitespace-nowrap"
            >
              {actionLabel}
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

interface GalluTourModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: 'parcours' | 'library' | 'practice') => void;
}

const TOUR_STEPS: Array<{
  title: string;
  body: string;
  location: string;
  ctaLabel: string;
  view: 'parcours' | 'library' | 'practice';
  icon: typeof GraduationCap;
  pose: GalluPose;
}> = [
  {
    title: 'Parcours structuré sur 6 mois',
    body: "Moi c'est Gallu. Ton parcours est structuré autour de morceaux réels avec des exercices progressifs : chaque séance sépare le cours, les exercices interactifs et le bilan. Tu peux aussi réorganiser, renommer et enrichir le parcours.",
    location: 'Onglet Parcours',
    ctaLabel: 'Ouvrir le Parcours',
    view: 'parcours',
    icon: GraduationCap,
    pose: 'play',
  },
  {
    title: 'Paliers de vitesse & XP réelle',
    body: "Clique directement sur un palier BPM pour régler le rythme instantanément. Une fois l'exercice fluide 3 fois de suite, coche la case à côté pour valider ce palier, gagner de l'XP et comparer ton avancement entre les leçons.",
    location: 'Sur chaque exercice',
    ctaLabel: 'Voir les exercices',
    view: 'parcours',
    icon: Gauge,
    pose: 'coach',
  },
  {
    title: 'Bibliothèque & 31 morceaux du cours',
    body: "Tes morceaux sont classés par dossiers, styles et favoris. Tu peux importer le pack HAR des 31 chansons du cours en un clic, ou ajouter tes fichiers Guitar Pro et MusicXML depuis le bouton Importer.",
    location: 'Onglet Bibliothèque · bouton Importer',
    ctaLabel: 'Ouvrir la Bibliothèque',
    view: 'library',
    icon: BookOpen,
    pose: 'play',
  },
  {
    title: 'Décompte automatique en leçon',
    body: "Quand tu ouvres un exercice de leçon, le décompte 1 · 2 · 3 · 4 s'active automatiquement avant la première note. Accordeur micro, métronome, boucle de mesure et mixeur multi-pistes restent réunis autour de la partition.",
    location: 'Onglet Lecteur & Exercices',
    ctaLabel: 'Ouvrir le Lecteur',
    view: 'practice',
    icon: Music2,
    pose: 'coach',
  },
];

export function GalluTourModal({ open, onClose, onNavigate }: GalluTourModalProps) {
  const [stepIdx, setStepIdx] = useState(0);
  if (!open) return null;

  const step = TOUR_STEPS[stepIdx];
  const Icon = step.icon;
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Présentation des outils par Gallu"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#3a3154] bg-[#161320] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#2b253d] px-5 py-4">
          <div className="flex items-center gap-3">
            <GalluAvatar size="md" pose={step.pose} />
            <div>
              <div className="font-['Outfit'] text-sm font-bold text-white">
                Gallu · Présentation des outils
              </div>
              <div className="font-['JetBrains_Mono'] text-[11px] text-[#a39bb8] tabular-nums">
                {stepIdx + 1} / {TOUR_STEPS.length} · {step.location}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la présentation"
            className="rounded-lg p-1.5 text-[#a39bb8] hover:bg-[#1e1a2b] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#663399]/25 text-[#d9b8f5]">
              <Icon className="h-5 w-5" />
            </div>
            <h2 className="font-['Outfit'] text-xl font-bold text-white">{step.title}</h2>
          </div>

          <p className="text-sm leading-relaxed text-[#d6cfe6]">{step.body}</p>

          <div className="flex items-center gap-1.5 pt-1">
            {TOUR_STEPS.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Étape ${i + 1}`}
                onClick={() => setStepIdx(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === stepIdx ? 'w-7 bg-[#8a4fd1]' : 'w-2 bg-[#3a3154] hover:bg-[#5c4e80]'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2b253d] bg-[#120f1b] px-5 py-3.5">
          <button
            type="button"
            onClick={() => {
              onNavigate(step.view);
              onClose();
            }}
            className="text-xs font-medium text-[#c9a7eb] hover:text-white"
          >
            {step.ctaLabel}
          </button>

          <div className="flex items-center gap-2">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="rounded-lg border border-[#2b253d] bg-[#1e1a2b] px-3.5 py-2 text-xs font-medium text-[#ede9f5] hover:border-[#8a4fd1]"
              >
                Précédent
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  setStepIdx(0);
                  onClose();
                } else {
                  setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#663399] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7b42b5]"
            >
              {isLast ? 'Terminer' : 'Suivant'}
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
