import { CourseDataset } from './courseModel';

export const COURSE_CUSTOM_STORAGE_KEY = 'basscours_parcours_custom_v1';

export function loadCustomCourseDataset(): CourseDataset | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(COURSE_CUSTOM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CourseDataset;
    if (
      parsed?.format !== 'basscours.parcours-basse' ||
      !Array.isArray(parsed.weeks) ||
      parsed.weeks.length === 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCustomCourseDataset(dataset: CourseDataset): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(COURSE_CUSTOM_STORAGE_KEY, JSON.stringify(dataset));
  } catch {
    // Quota full or storage blocked; ignore safely
  }
}

export function clearCustomCourseDataset(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(COURSE_CUSTOM_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function exportCourseDatasetJson(dataset: CourseDataset): string {
  return JSON.stringify(dataset, null, 2);
}

export function parseCourseDatasetJson(
  rawText: string
): { dataset: CourseDataset | null; error: string | null } {
  try {
    const parsed = JSON.parse(rawText) as CourseDataset;
    if (!parsed || typeof parsed !== 'object') {
      return { dataset: null, error: 'Fichier JSON invalide.' };
    }
    if (parsed.format !== 'basscours.parcours-basse' || !Array.isArray(parsed.weeks)) {
      return {
        dataset: null,
        error: 'Format non reconnu (attendu : parcours Bass Cours).',
      };
    }
    if (parsed.weeks.length === 0) {
      return { dataset: null, error: 'Ce parcours ne contient aucune semaine.' };
    }
    return { dataset: parsed, error: null };
  } catch {
    return { dataset: null, error: 'Impossible de lire ce fichier JSON.' };
  }
}
