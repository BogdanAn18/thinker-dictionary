import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeTextImport } from '../src/data/text-import';

const now = Date.UTC(2026, 11, 6);

test('reads mixed separators without splitting dashes inside the term', () => {
  const { data, skippedLines } = decodeTextImport(
    '\uFEFFГлоссарий\r\n'
    + 'Гетерогенность - Состав из разных элементов.\r\n'
    + '«До — после» (две точки — времени) — Сравнение состояний.\r\n'
    + 'Дисперсия – Мера разброса.\r\n'
    + 'Континуум\tНепрерывная совокупность.\r\n'
    + 'Равновесие: Состояние системы — сумма сил равна нулю.',
    'ru-ru',
    now,
  );
  assert.equal(skippedLines, 1);
  assert.deepEqual(data.words.map(({ term }) => term), [
    'Гетерогенность', '«До — после» (две точки — времени)', 'Дисперсия', 'Континуум', 'Равновесие',
  ]);
  assert.equal(data.words.at(-1)?.definitions[0], 'Состояние системы — сумма сил равна нулю.');
  assert.ok(data.words.every(({ language, addedAt }) => language === 'ru' && addedAt === now));
});

test('keeps multiline notes and reads explicit examples and translations', () => {
  const { data, skippedLines } = decodeTextImport(
    '# Заметки\n'
    + 'prototype — Ранняя рабочая модель.\n'
    + 'Её используют для проверки идеи.\n\n'
    + '  Уровень: может быть любым.\n'
    + 'Пример: We tested a prototype.\n'
    + '  The prototype worked.\n'
    + 'Перевод: прототип',
    'en-ru',
    now,
  );
  assert.equal(skippedLines, 1);
  const [word] = data.words;
  assert.equal(word.directionId, 'en-ru');
  assert.equal(word.language, 'en');
  assert.deepEqual(word.definitions, ['Ранняя рабочая модель.\nЕё используют для проверки идеи.\n\n  Уровень: может быть любым.']);
  assert.equal(word.example, 'We tested a prototype.\n  The prototype worked.');
  assert.equal(word.translation, 'прототип');
  assert.deepEqual(data.lookups, []);
  assert.deepEqual(data.reviews, []);
});

test('recognizes notes with a parenthesized alternate spelling before the definition', () => {
  const { data } = decodeTextImport(
    'Холодное копчение (cold smoking) Метод обработки: дым подают без сильного нагрева.\n'
    + 'Лакуна — Пропуск в тексте. Например: рукопись имеет лакуну в середине главы.',
    'ru-ru',
    now,
  );
  assert.deepEqual(data.words.map(({ term }) => term), ['Холодное копчение (cold smoking)', 'Лакуна']);
  assert.deepEqual(data.words[0].definitions, ['Метод обработки: дым подают без сильного нагрева.']);
  assert.deepEqual(data.words[1].definitions, ['Пропуск в тексте.']);
  assert.equal(data.words[1].example, 'рукопись имеет лакуну в середине главы.');
});

test('rejects unreadable text and files without a recognizable card', () => {
  assert.throws(() => decodeTextImport('термин - \uFFFD', 'ru-ru'), /кодировке UTF-8/);
  assert.throws(() => decodeTextImport('Заголовок\nСвободный текст без разделителя', 'ru-ru'), /не найдены карточки/);
});
