import type { AppData } from '../model';

const STORAGE_KEY = 'slovnik:dictionary:v1';

export async function loadData(): Promise<AppData | null> {
  const contents = localStorage.getItem(STORAGE_KEY);
  return contents === null ? null : JSON.parse(contents);
}

export async function saveData(data: AppData): Promise<void> {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}
