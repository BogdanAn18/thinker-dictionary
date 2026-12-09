export type Direction = { id: string; from: string; to: string; label: string };
export const LANGUAGES: Record<string, string> = { ru: 'Русский', en: 'Английский' };
export const DIRECTIONS: Direction[] = [
  { id: 'en-ru', from: 'en', to: 'ru', label: 'Анг → Рус' },
  { id: 'ru-en', from: 'ru', to: 'en', label: 'Рус → Анг' },
  { id: 'ru-ru', from: 'ru', to: 'ru', label: 'Рус → Рус' },
  { id: 'en-en', from: 'en', to: 'en', label: 'Анг → Анг' },
];
export const DEFAULT_DIRECTION = 'ru-ru';
export const directionFor = (id: string) => DIRECTIONS.find(direction => direction.id === id)
  ?? DIRECTIONS.find(direction => direction.id === DEFAULT_DIRECTION)!;
export const languageName = (code: string) => LANGUAGES[code] ?? code.toUpperCase();

export type QuestionType = 'flashcard' | 'choice' | 'reverse' | 'translation' | 'cloze' | 'explain';
export type Skill = 'recall' | 'recognition';
export type Rating = 1 | 2 | 3 | 4;
export type Schedule = {
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: 0 | 1 | 2 | 3;
  last_review?: number;
};

export type WordSource = { id: string; title: string; url: string };
export type Collection = { id: string; name: string };
export type Word = {
  id: string;
  term: string;
  language: string;
  directionId: string;
  translation: string;
  definitions: string[];
  transcription: string;
  example: string;
  context: string;
  personalNote: string;
  synonyms: string[];
  antonyms: string[];
  related: string[];
  sources: WordSource[];
  tags: string[];
  collectionIds: string[];
  addedAt: number;
  updatedAt: number;
  manualPriority: number;
  recall: Schedule | null;
  recognition: Schedule | null;
};
export type Lookup = { id: string; wordId: string; at: number };
export type Review = {
  id: string;
  wordId: string;
  at: number;
  type: QuestionType;
  skill: Skill;
  rating: Rating;
  answer: string;
};
export type CustomSource = { id: string; title: string; template: string };
export type PriorityWeights = { frequency: number; recency: number; forgetting: number; performance: number; importance: number };
export const DEFAULT_WEIGHTS: PriorityWeights = { frequency: 25, recency: 15, forgetting: 25, performance: 15, importance: 20 };
export type PracticePreset = {
  id: string;
  name: string;
  dueOnly: boolean;
  collectionIds: string[];
  languages: string[];
  types: QuestionType[];
  count: number;
  checkMode: 'immediate' | 'deferred';
};
export type Settings = {
  theme: 'system' | 'light' | 'dark';
  browser: 'in-app' | 'external';
  customSources: CustomSource[];
  priorityWeights: PriorityWeights;
  reminder: { enabled: boolean; hour: number; minute: number };
  directionId: string;
  enabledDirections: string[];
  activeDeckId: string | null;
  deckDisplay: 'always' | 'when-needed' | 'hidden';
  deckSort: 'personal' | 'name' | 'recent';
  installedDecks: string[];
  reviewPresets: PracticePreset[];
};
export type AppData = {
  words: Word[];
  collections: Collection[];
  lookups: Lookup[];
  reviews: Review[];
  settings: Settings;
};

export function defaultSettings(): Settings {
  return {
    theme: 'system',
    browser: 'in-app',
    customSources: [],
    priorityWeights: { ...DEFAULT_WEIGHTS },
    reminder: { enabled: false, hour: 19, minute: 0 },
    directionId: DEFAULT_DIRECTION,
    enabledDirections: DIRECTIONS.map(direction => direction.id),
    activeDeckId: null,
    deckDisplay: 'when-needed',
    deckSort: 'personal',
    installedDecks: [],
    reviewPresets: [],
  };
}

export function enabledDirections(settings: Pick<Settings, 'enabledDirections'>): Direction[] {
  const visible = DIRECTIONS.filter(direction => settings.enabledDirections?.includes(direction.id));
  return visible.length ? visible : DIRECTIONS;
}

export function activeDeck(data: AppData) {
  return data.collections.find(deck => deck.id === data.settings.activeDeckId);
}

export function sortDecks(data: AppData): Collection[] {
  if (data.settings.deckSort === 'name') {
    return [...data.collections].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }
  if (data.settings.deckSort !== 'recent') return data.collections;

  const wordActivity = new Map<string, number>();
  const deckActivity = new Map<string, number>();
  for (const event of [...data.lookups, ...data.reviews]) {
    wordActivity.set(event.wordId, Math.max(event.at, wordActivity.get(event.wordId) ?? 0));
  }
  for (const word of data.words) {
    const time = Math.max(word.updatedAt, wordActivity.get(word.id) ?? 0);
    for (const id of word.collectionIds) {
      deckActivity.set(id, Math.max(time, deckActivity.get(id) ?? 0));
    }
  }
  return [...data.collections].sort((a, b) => (deckActivity.get(b.id) ?? 0) - (deckActivity.get(a.id) ?? 0));
}

export function emptyData(): AppData {
  return { words: [], collections: [], lookups: [], reviews: [], settings: defaultSettings() };
}

export function makeId() {
  return globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeTerm(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase().replace(/ё/gu, 'е');
}

export function createWord(term = '', directionId = DEFAULT_DIRECTION, now = Date.now()): Word {
  return {
    id: makeId(),
    term,
    language: directionFor(directionId).from,
    directionId,
    translation: '',
    definitions: [],
    transcription: '',
    example: '',
    context: '',
    personalNote: '',
    synonyms: [],
    antonyms: [],
    related: [],
    sources: [],
    tags: [],
    collectionIds: [],
    addedAt: now,
    updatedAt: now,
    manualPriority: 0,
    recall: null,
    recognition: null,
  };
}

export function pluralWords(count: number) {
  if (count % 100 >= 11 && count % 100 <= 14) return 'слов';
  if (count % 10 === 1) return 'слово';
  if (count % 10 >= 2 && count % 10 <= 4) return 'слова';
  return 'слов';
}
