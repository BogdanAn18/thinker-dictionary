import assert from 'node:assert/strict';
import test from 'node:test';
import { createWord, defaultSettings, emptyData, type AppData, type PracticePreset, type Schedule, type Settings } from '../src/model';
import {
  decodeCsvBackup,
  decodeJsonBackup,
  encodeCsvBackup,
  encodeJsonBackup,
  mergeCsvBackup,
  normalizeSettings,
} from '../src/data/backup-codec';
import { loadData as loadBrowserData, saveData as saveBrowserData } from '../src/data/repository.web';

const now = Date.UTC(2026, 11, 6);
const schedule: Schedule = {
  due: now + 86_400_000, elapsed_days: 0, scheduled_days: 1, stability: 2, difficulty: 4,
  learning_steps: 0, reps: 1, lapses: 0, state: 2, last_review: now,
};

function dictionary(): AppData {
  const data = emptyData();
  data.collections = [{ id: 'humanities', name: 'Философия' }, { id: 'psychology', name: 'Психология' }];
  data.words = [{
    ...createWord('амбивалентность', 'ru-ru', now),
    definitions: ['Сосуществование противоположных чувств', 'Двойственность'],
    transcription: 'ам-би-ва-ле́нт-ность',
    example: 'Он чувствовал “и так, и так”.\nВо втором предложении есть "кавычки"; запятая, тоже.',
    context: 'Заметка\r\nВторой абзац',
    personalNote: 'Собственное объяснение',
    synonyms: ['двойственность'],
    antonyms: ['однозначность'],
    related: ['противоречие'],
    translation: 'ambivalence',
    sources: [{ id: 'source', title: 'Словарь', url: 'https://ru.wiktionary.org/wiki/амбивалентность' }],
    collectionIds: data.collections.map(({ id }) => id),
    tags: ['чувства', 'понятия'],
    manualPriority: 1,
    recall: schedule,
  }];
  data.lookups = [{ id: 'lookup', wordId: data.words[0].id, at: now }];
  data.reviews = [{ id: 'review', wordId: data.words[0].id, at: now, type: 'explain', skill: 'recall', rating: 3, answer: 'Два чувства' }];
  data.settings.customSources = [{ id: 'custom', title: 'Университет', template: 'https://example.org/{from}/?q={query}' }];
  return data;
}

test('JSON restores the dictionary, preferences, visits and review history', () => {
  const data = dictionary();
  assert.deepEqual(decodeJsonBackup(encodeJsonBackup(data)), data);
});

test('JSON migrates older preferences without losing dictionary contents or history', () => {
  const data = dictionary();
  const oldSettings = {
    theme: 'dark', browser: 'external', directionId: 'ru-en',
    customSources: data.settings.customSources,
    priorityWeights: data.settings.priorityWeights,
    reminder: { enabled: true, hour: 21, minute: 5 },
  };
  const contents = JSON.stringify({ format: 'slovnik-backup', version: 1, data: { ...data, settings: oldSettings } });
  assert.deepEqual(decodeJsonBackup(contents), {
    ...data,
    settings: { ...defaultSettings(), ...oldSettings },
  });
});

test('JSON preserves deck preferences and review presets without including purchase metadata', () => {
  const data = dictionary();
  const preset: PracticePreset = {
    id: 'one', name: 'Активное воспроизведение', dueOnly: true, collectionIds: ['humanities'],
    languages: ['ru'], types: ['reverse', 'explain'], count: 15, checkMode: 'deferred',
  };
  const settings: Settings = {
    ...data.settings,
    directionId: 'en-en', enabledDirections: ['en-ru', 'en-en'], activeDeckId: 'humanities',
    deckDisplay: 'always', deckSort: 'recent', installedDecks: ['starter-vocabulary'], reviewPresets: [preset],
  };
  const external = { ...data, settings: { ...settings, purchaseRights: ['example'] }, purchaseToken: 'example' };
  const contents = encodeJsonBackup(external);
  assert.doesNotMatch(contents, /purchaseRights|purchaseToken/);
  assert.deepEqual(decodeJsonBackup(contents), { ...data, settings });
  assert.deepEqual(decodeJsonBackup(JSON.stringify(external)), { ...data, settings });
});

test('preference migration resolves stale choices and filters malformed preset entries', () => {
  const defaults = defaultSettings();
  const valid = {
    id: 'one', name: ' Смешанный тест ', dueOnly: false, collectionIds: ['past', 'past'],
    languages: ['en', 'en'], types: [], count: 7, checkMode: 'immediate',
  };
  const migrated = normalizeSettings({
    ...defaults, directionId: 'ru-ru', enabledDirections: ['unknown', 'en-en', 'en-en'],
    deckDisplay: 'wrong', deckSort: false, installedDecks: ['starter', '', 'starter', 3],
    activeDeckId: 'removed', reviewPresets: [
      valid, { ...valid, id: 'bad-type', types: ['unknown'] }, { ...valid, id: 'bad-count', count: 0 },
      { ...valid, id: 'bad-mode', checkMode: '' }, { ...valid, id: 'two', types: ['choice', 'wrong', 'choice'] },
    ],
  }, []);
  assert.deepEqual(migrated.enabledDirections, ['en-en']);
  assert.equal(migrated.directionId, 'en-en');
  assert.equal(migrated.activeDeckId, null);
  assert.equal(migrated.deckDisplay, defaults.deckDisplay);
  assert.equal(migrated.deckSort, defaults.deckSort);
  assert.deepEqual(migrated.installedDecks, ['starter']);
  assert.deepEqual(migrated.reviewPresets, [
    { ...valid, name: 'Смешанный тест', collectionIds: ['past'], languages: ['en'] },
    { ...valid, id: 'two', name: 'Смешанный тест', collectionIds: ['past'], languages: ['en'], types: ['choice'] },
  ]);
  assert.deepEqual(normalizeSettings({ ...defaults, enabledDirections: [] }).enabledDirections, defaults.enabledDirections);
});

test('legacy browser storage loads and writes using the current preference schema', async (t) => {
  const data = dictionary();
  const initial = {
    ...data,
    settings: {
      theme: 'dark', browser: 'external', directionId: 'ru-ru',
      customSources: data.settings.customSources, priorityWeights: data.settings.priorityWeights,
      reminder: data.settings.reminder,
    },
    purchaseToken: 'example',
  };
  let contents = JSON.stringify(initial);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => contents, setItem: (_key: string, value: string) => { contents = value; } },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  const restored = await loadBrowserData();
  assert.deepEqual(restored, { ...data, settings: { ...defaultSettings(), ...initial.settings } });
  assert.ok(restored);
  restored.settings.activeDeckId = 'psychology';
  await saveBrowserData(restored);
  assert.equal(JSON.parse(contents).settings.activeDeckId, 'psychology');
  assert.doesNotMatch(contents, /purchaseToken/);
});

test('CSV preserves card fields and multiple collection memberships', () => {
  const original = dictionary();
  const imported = decodeCsvBackup(encodeCsvBackup(original));
  assert.deepEqual(imported.collections.map(({ name }) => name), original.collections.map(({ name }) => name));
  assert.deepEqual(imported.words[0].collectionIds, imported.collections.map(({ id }) => id));
  assert.deepEqual(
    { ...imported.words[0], collectionIds: original.words[0].collectionIds },
    original.words[0],
  );
});

test('CSV supports the English → English direction', () => {
  const data = decodeCsvBackup('Word,Direction,Definition\nserendipity,Анг → Анг,A fortunate discovery', now);
  assert.equal(data.words[0].directionId, 'en-en');
  assert.equal(data.words[0].language, 'en');
  assert.deepEqual(decodeCsvBackup(encodeCsvBackup(data)).words, data.words);
});

test('CSV merges new details while preserving the original card and its schedule', () => {
  const current = dictionary();
  const incoming = decodeCsvBackup(
    'Слово;Язык;Направление;Определение;Подборки\r\n'
    + 'Амбивалентность;Русский;Рус → Рус;Новое определение;"Психология|Литература"\r\n'
    + 'амбивалентность;ru;ru → en;ambivalence;Философия',
    now,
  );
  const merged = mergeCsvBackup(current, incoming, now + 1);
  assert.equal(merged.words.length, 2);
  assert.equal(merged.words[0].id, current.words[0].id);
  assert.deepEqual(merged.words[0].recall, schedule);
  assert.deepEqual(merged.words[0].definitions, [...current.words[0].definitions, 'Новое определение']);
  assert.deepEqual(merged.lookups, current.lookups);
  assert.deepEqual(merged.reviews, current.reviews);
  assert.equal(merged.words[1].directionId, 'ru-en');
  assert.equal(merged.collections.length, 3);
  assert.deepEqual(mergeCsvBackup(merged, incoming, now + 2), merged);
});

test('invalid file data yields an error before a partial import', () => {
  assert.throws(() => decodeJsonBackup('{"format":"slovnik-backup","version":2}'), /другая версия/);
  assert.throws(() => decodeCsvBackup('Слово,Перевод\nambivalence,"двойственность'), /незакрытая кавычка/);
  assert.throws(() => decodeCsvBackup('Слово,Приоритет\nслово,5'), /Строка данных 1/);
});
