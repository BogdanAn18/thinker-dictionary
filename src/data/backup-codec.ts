import {
  createWord,
  DIRECTIONS,
  emptyData,
  makeId,
  normalizeTerm,
  type AppData,
  type Collection,
  type Lookup,
  type Review,
  type Schedule,
  type Settings,
  type Word,
  type WordSource,
} from '../model';
import { parseCsv, stringifyCsv } from './csv';

const BACKUP_FORMAT = 'slovnik-backup';
const BACKUP_VERSION = 1;
const QUESTION_TYPES: readonly unknown[] = ['flashcard', 'choice', 'reverse', 'translation', 'cloze', 'explain'];
const WEIGHT_FIELDS = ['frequency', 'recency', 'forgetting', 'performance', 'importance'] as const;
const OPTIONAL_TEXT_FIELDS = ['translation', 'transcription', 'example', 'context', 'personalNote'] as const;
const TEXT_LIST_FIELDS = ['definitions', 'synonyms', 'antonyms', 'related', 'tags'] as const;

const CSV_HEADERS = [
  'term', 'language', 'directionId', 'translation', 'definitions', 'transcription', 'example',
  'context', 'personalNote', 'synonyms', 'antonyms', 'related', 'sources', 'tags', 'collections',
  'addedAt', 'updatedAt', 'manualPriority', 'recall', 'recognition', 'id',
] as const;
type CsvHeader = (typeof CSV_HEADERS)[number];

const CSV_ALIASES = new Map<string, CsvHeader>([
  ...CSV_HEADERS.map((name): [string, CsvHeader] => [name.toLowerCase(), name]),
  ['word', 'term'], ['expression', 'term'], ['слово', 'term'], ['термин', 'term'], ['выражение', 'term'],
  ['язык', 'language'], ['direction', 'directionId'], ['направление', 'directionId'],
  ['перевод', 'translation'], ['definition', 'definitions'], ['определение', 'definitions'],
  ['определения', 'definitions'], ['транскрипция', 'transcription'], ['пример', 'example'],
  ['контекст', 'context'], ['объяснение', 'personalNote'], ['пояснение', 'personalNote'],
  ['синонимы', 'synonyms'], ['антонимы', 'antonyms'], ['связанныепонятия', 'related'],
  ['источники', 'sources'], ['source', 'sources'], ['url', 'sources'], ['ссылка', 'sources'],
  ['теги', 'tags'], ['category', 'collections'], ['categories', 'collections'],
  ['категория', 'collections'], ['категории', 'collections'], ['подборки', 'collections'],
  ['priority', 'manualPriority'], ['приоритет', 'manualPriority'], ['датадобавления', 'addedAt'],
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

function hasText(value: unknown): value is string {
  return isText(value) && value.trim().length > 0;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isTimestamp(value: unknown): value is number {
  return isNumber(value) && value >= 0 && value <= 8.64e15;
}

function isPriority(value: unknown): value is number {
  return isNumber(value) && Number.isInteger(value) && value >= -2 && value <= 2;
}

function isRangeInteger(value: unknown, min: number, max: number): value is number {
  return isNumber(value) && Number.isInteger(value) && value >= min && value <= max;
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isText);
}

function isUrl(value: unknown): value is string {
  if (!isText(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isSource(value: unknown): value is WordSource {
  return isObject(value) && hasText(value.id) && isText(value.title) && isUrl(value.url);
}

function isSchedule(value: unknown): value is Schedule | null {
  if (value === null) return true;
  if (!isObject(value) || !isTimestamp(value.due)) return false;
  if (value.last_review !== undefined && !isTimestamp(value.last_review)) return false;
  return [0, 1, 2, 3].includes(value.state as number)
    && ['stability', 'difficulty', 'elapsed_days', 'scheduled_days', 'learning_steps', 'reps', 'lapses']
      .every((field) => isNumber(value[field]) && value[field] >= 0);
}

function isWord(value: unknown): value is Word {
  return isObject(value)
    && [value.id, value.term, value.language, value.directionId].every(hasText)
    && OPTIONAL_TEXT_FIELDS.every((field) => isText(value[field]))
    && TEXT_LIST_FIELDS.every((field) => isTextList(value[field]))
    && isTextList(value.collectionIds)
    && Array.isArray(value.sources) && value.sources.every(isSource)
    && isTimestamp(value.addedAt) && isTimestamp(value.updatedAt)
    && isPriority(value.manualPriority)
    && isSchedule(value.recall) && isSchedule(value.recognition);
}

function isCollection(value: unknown): value is Collection {
  return isObject(value) && hasText(value.id) && hasText(value.name);
}

function isLookup(value: unknown): value is Lookup {
  return isObject(value) && hasText(value.id) && hasText(value.wordId) && isTimestamp(value.at);
}

function isReview(value: unknown): value is Review {
  return isObject(value) && QUESTION_TYPES.includes(value.type)
    && (value.skill === 'recall' || value.skill === 'recognition')
    && isRangeInteger(value.rating, 1, 4) && isText(value.answer) && isLookup(value);
}

function isCustomSource(value: unknown): boolean {
  return isObject(value) && hasText(value.id) && hasText(value.title) && isText(value.template)
    && /^https:\/\/[^/\s?#{}]+(?=[/?#]|$)/i.test(value.template)
    && value.template.includes('{query}')
    && isUrl(value.template.replaceAll('{query}', 'sample').replaceAll('{from}', 'ru').replaceAll('{to}', 'en'));
}

function isSettings(value: unknown): value is Settings {
  if (!isObject(value)) return false;
  const { theme, browser, customSources, priorityWeights, reminder, directionId } = value;
  return (theme === 'system' || theme === 'light' || theme === 'dark')
    && (browser === 'in-app' || browser === 'external')
    && Array.isArray(customSources) && customSources.every(isCustomSource)
    && isObject(priorityWeights)
    && WEIGHT_FIELDS.every((field) => isNumber(priorityWeights[field]) && priorityWeights[field] >= 0)
    && Number.isFinite(WEIGHT_FIELDS.reduce((sum, field) => sum + Number(priorityWeights[field]), 0))
    && isObject(reminder) && typeof reminder.enabled === 'boolean'
    && isRangeInteger(reminder.hour, 0, 23) && isRangeInteger(reminder.minute, 0, 59)
    && hasText(directionId);
}

function checkRows<T extends { id: string }>(
  rows: unknown,
  check: (row: unknown) => row is T,
  label: string,
): T[] {
  if (!Array.isArray(rows) || !rows.every(check)) throw new Error(`В JSON повреждён раздел «${label}».`);
  if (new Set(rows.map(({ id }) => id)).size !== rows.length) {
    throw new Error(`В разделе «${label}» повторяются идентификаторы.`);
  }
  return rows;
}

export function encodeJsonBackup(data: AppData): string {
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, data }, null, 2);
}

export function decodeJsonBackup(contents: string): AppData {
  let payload: unknown;
  try {
    payload = JSON.parse(contents.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('В файле ошибка формата JSON.');
  }

  if (isObject(payload) && 'format' in payload) {
    if (payload.format !== BACKUP_FORMAT) throw new Error('Этот JSON создан для другого приложения.');
    if (payload.version !== BACKUP_VERSION) throw new Error('Для этой копии нужна другая версия «Лексикона».');
    payload = payload.data;
  }
  if (!isObject(payload)) throw new Error('Ожидается резервная копия словаря в JSON.');
  const { words, collections, lookups, reviews, settings } = payload;
  if (!isSettings(settings)) throw new Error('В JSON повреждён раздел «Настройки».');
  return {
    words: checkRows(words, isWord, 'Карточки'),
    collections: checkRows(collections, isCollection, 'Подборки'),
    lookups: checkRows(lookups, isLookup, 'Обращения'),
    reviews: checkRows(reviews, isReview, 'Повторения'),
    settings,
  };
}

export function encodeCsvBackup(data: AppData): string {
  const collections = new Map(data.collections.map(({ id, name }) => [id, name]));
  return stringifyCsv([
    CSV_HEADERS,
    ...data.words.map((word) => {
      const row = {
        ...word,
        definitions: JSON.stringify(word.definitions),
        synonyms: JSON.stringify(word.synonyms),
        antonyms: JSON.stringify(word.antonyms),
        related: JSON.stringify(word.related),
        sources: JSON.stringify(word.sources),
        tags: JSON.stringify(word.tags),
        collections: JSON.stringify(word.collectionIds.map((id) => collections.get(id)).filter(hasText)),
        addedAt: String(word.addedAt),
        updatedAt: String(word.updatedAt),
        manualPriority: String(word.manualPriority),
        recall: word.recall ? JSON.stringify(word.recall) : '',
        recognition: word.recognition ? JSON.stringify(word.recognition) : '',
      };
      return CSV_HEADERS.map((field) => row[field]);
    }),
  ]);
}

function readList(value: string, splitText: boolean): string[] {
  if (!value.trim()) return [];
  if (/^\s*\[\s*["\]]/.test(value)) {
    const list: unknown = JSON.parse(value);
    if (!isTextList(list)) throw new Error('Ожидается список текстовых значений.');
    return list;
  }
  return splitText ? value.split(/[|;\r\n]/u).map((text) => text.trim()).filter(Boolean) : [value];
}

function readSources(value: string): WordSource[] {
  if (!value.trim()) return [];
  if (value.trimStart().startsWith('[')) {
    const sources: unknown = JSON.parse(value);
    if (!Array.isArray(sources) || !sources.every(isSource)) throw new Error('Проверьте список источников.');
    return sources;
  }
  return value.split(/[|\r\n]/u).filter((url) => url.trim()).map((value) => {
    const url = value.trim();
    if (!isUrl(url)) throw new Error('У источника должен быть полный адрес сайта.');
    return { id: makeId(), title: new URL(url).hostname, url };
  });
}

function readDate(value: string, fallback: number): number {
  if (!value.trim()) return fallback;
  const date = /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : Date.parse(value);
  if (!isTimestamp(date)) throw new Error('Проверьте дату добавления или изменения.');
  return date;
}

function readSchedule(value: string): Schedule | null {
  if (!value.trim()) return null;
  const schedule: unknown = JSON.parse(value);
  if (!isSchedule(schedule)) throw new Error('Проверьте данные интервальных повторений.');
  return schedule;
}

function readLanguage(value: string): string {
  const language = value.trim().toLowerCase();
  if (['en', 'английский', 'english', 'eng'].includes(language)) return 'en';
  if (['ru', 'русский', 'russian', 'rus'].includes(language)) return 'ru';
  return value.trim();
}

function readDirection(directionValue: string, language: string, term: string): string {
  const direction = directionValue.trim();
  if (direction) {
    const code = direction.replace(/\s*(?:→|->|_)\s*/u, '-');
    const known = DIRECTIONS.find(({ id, label }) => id === code.toLowerCase()
      || label.toLowerCase() === direction.toLowerCase());
    return known?.id ?? code;
  }
  return `${language || (/^[a-z]/i.test(term.trim()) ? 'en' : 'ru')}-ru`;
}

export function decodeCsvBackup(contents: string, now = Date.now()): AppData {
  const [header, ...rows] = parseCsv(contents);
  if (!header) throw new Error('В CSV отсутствует заголовок.');
  const indexes = new Map<CsvHeader, number>();
  for (const [index, cell] of header.entries()) {
    const key = CSV_ALIASES.get(normalizeTerm(cell).replace(/[ _-]/g, ''));
    if (!key) continue;
    if (indexes.has(key)) throw new Error(`В CSV повторяется столбец «${cell}».`);
    indexes.set(key, index);
  }
  if (!indexes.has('term')) throw new Error('Добавьте столбец «term» или «Слово» в CSV.');

  const data = emptyData();
  const collections = new Map<string, Collection>();
  for (const [index, row] of rows.entries()) {
    const get = (field: CsvHeader) => row[indexes.get(field) ?? -1] ?? '';
    try {
      if (row.length > header.length) throw new Error('В строке больше столбцов, чем в заголовке.');
      const term = get('term');
      if (!term.trim()) throw new Error('Укажите слово или выражение.');
      const explicitLanguage = readLanguage(get('language'));
      const directionId = readDirection(get('directionId'), explicitLanguage, term);
      const word = createWord(term, directionId, now);
      word.id = get('id').trim() || word.id;
      word.language = explicitLanguage || DIRECTIONS.find(({ id }) => id === directionId)?.from || directionId.split('-')[0];
      word.addedAt = readDate(get('addedAt'), now);
      word.updatedAt = readDate(get('updatedAt'), word.addedAt);
      const priority = Number(get('manualPriority'));
      if (!isPriority(priority)) throw new Error('Приоритет должен быть целым числом от −2 до 2.');
      word.manualPriority = priority;
      for (const field of OPTIONAL_TEXT_FIELDS) word[field] = get(field);
      for (const field of TEXT_LIST_FIELDS) word[field] = readList(get(field), field !== 'definitions');
      word.sources = readSources(get('sources'));
      word.recall = readSchedule(get('recall'));
      word.recognition = readSchedule(get('recognition'));
      word.collectionIds = readList(get('collections'), true).filter(hasText).map((name) => {
        const key = normalizeTerm(name);
        let collection = collections.get(key);
        if (!collection) {
          collection = { id: makeId(), name };
          collections.set(key, collection);
        }
        return collection.id;
      });
      if (!isWord(word)) throw new Error('Проверьте значения полей карточки.');
      data.words.push(word);
    } catch (error) {
      const reason = error instanceof SyntaxError
        ? 'Проверьте запись списка или данных повторений.'
        : error instanceof Error ? error.message : 'Проверьте поля карточки.';
      throw new Error(`Строка данных ${index + 1}. ${reason}`);
    }
  }
  data.collections = [...collections.values()];
  return data;
}

function mergeUnique<T>(left: T[], right: T[], key: (value: T) => string): T[] {
  const known = new Set(left.map(key));
  const result = [...left];
  for (const item of right) {
    const id = key(item);
    if (known.has(id)) continue;
    known.add(id);
    result.push(item);
  }
  return result;
}

function allocateId(preferred: string, reserved: Set<string>): string {
  let id = preferred;
  while (reserved.has(id)) id = makeId();
  reserved.add(id);
  return id;
}

export function mergeCsvBackup(current: AppData, incoming: AppData, now = Date.now()): AppData {
  const collections = [...current.collections];
  const collectionsByName = new Map(collections.map((item) => [normalizeTerm(item.name), item]));
  const collectionIds = new Set(collections.map(({ id }) => id));
  const incomingCollectionIds = new Map<string, string>();
  for (const item of incoming.collections) {
    const key = normalizeTerm(item.name);
    let collection = collectionsByName.get(key);
    if (!collection) {
      collection = { ...item, id: allocateId(item.id, collectionIds) };
      collections.push(collection);
      collectionsByName.set(key, collection);
    }
    incomingCollectionIds.set(item.id, collection.id);
  }

  const words = [...current.words];
  const wordIds = new Set(words.map(({ id }) => id));
  const wordKey = (word: Word) => JSON.stringify([word.directionId, normalizeTerm(word.term)]);
  const wordIndexes = new Map(words.map((word, index) => [wordKey(word), index]));
  for (const word of incoming.words) {
    const key = wordKey(word);
    const index = wordIndexes.get(key);
    const incomingIds = word.collectionIds.map((id) => incomingCollectionIds.get(id)).filter(hasText);
    if (index === undefined) {
      wordIndexes.set(key, words.length);
      words.push({ ...word, id: allocateId(word.id, wordIds), collectionIds: [...new Set(incomingIds)] });
      continue;
    }

    const existing = words[index];
    const merged = { ...existing };
    for (const field of OPTIONAL_TEXT_FIELDS) merged[field] ||= word[field];
    for (const field of TEXT_LIST_FIELDS) merged[field] = mergeUnique(existing[field], word[field], (value) => value);
    merged.collectionIds = mergeUnique(existing.collectionIds, incomingIds, (value) => value);
    const sourceIds = new Set(existing.sources.map(({ id }) => id));
    merged.sources = mergeUnique(existing.sources, word.sources, ({ url }) => url).map((source) =>
      existing.sources.includes(source) ? source : { ...source, id: allocateId(source.id, sourceIds) },
    );
    if (JSON.stringify(merged) !== JSON.stringify(existing)) {
      words[index] = { ...merged, updatedAt: Math.max(now, existing.updatedAt) };
    }
  }

  return { ...current, collections, words };
}
