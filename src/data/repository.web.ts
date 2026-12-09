import type { AppData } from '../model';
import { normalizeSettings } from './backup-codec';

const STORAGE_KEY = 'slovnik:dictionary:v1';

export async function loadData(): Promise<AppData | null> {
  const contents = localStorage.getItem(STORAGE_KEY);
  if (contents === null) return null;
  const { words, collections, lookups, reviews, settings } = JSON.parse(contents);
  return { words, collections, lookups, reviews, settings: normalizeSettings(settings, collections) };
}

export async function saveData(data: AppData): Promise<void> {
  const { words, collections, lookups, reviews, settings } = data;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    words, collections, lookups, reviews, settings: normalizeSettings(settings, collections),
  }));
}
