import type { Collection, PracticePreset } from '../model';

export type PracticeFilters = Omit<PracticePreset, 'id' | 'name'>;

export function presetFilters(preset: PracticePreset, collections: Collection[]): PracticeFilters | null {
  const { collectionIds: savedIds, dueOnly, languages, types, count, checkMode } = preset;
  const collectionIds = savedIds.filter(id => collections.some(collection => collection.id === id));
  if (savedIds.length > 0 && collectionIds.length === 0) return null;
  return { dueOnly, collectionIds, languages, types, count, checkMode };
}
