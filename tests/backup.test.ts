import assert from 'node:assert/strict';
import test from 'node:test';
import { createWord, emptyData, type AppData, type Schedule } from '../src/model';
import {
  decodeCsvBackup,
  decodeJsonBackup,
  encodeCsvBackup,
  encodeJsonBackup,
  mergeCsvBackup,
} from '../src/data/backup-codec';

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
