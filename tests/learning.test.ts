import assert from 'node:assert/strict';
import test from 'node:test';
import { createWord, emptyData, type AppData, type QuestionType, type Word } from '../src/model';
import {
  applyReview, buildSession, getDueAt, getDueDates, getMastery, getPriority, getPriorityScores,
  getRetrievability, isDue, matchesAnswer, type SessionConfig,
} from '../src/learning';

const now = Date.UTC(2026, 11, 6, 12);
const day = 86_400_000;
const setup: SessionConfig = { collectionIds: [], languages: [], types: [], count: 10, dueOnly: false };

function saved(term: string, extra: Partial<Word> = {}): Word {
  return { ...createWord(term, extra.directionId, now - day), ...extra };
}

function withWords(...words: Word[]): AppData {
  return { ...emptyData(), words };
}

function questions(data: AppData, type: QuestionType, filters: Partial<SessionConfig> = {}) {
  return buildSession(data, { ...setup, types: [type], ...filters }, now, () => 0.5);
}

test('terms saved without answers remain searchable but have no review date', () => {
  const draft = saved('конъюнктура');
  const ready = saved('апперцепция', { definitions: ['Восприятие с опорой на предыдущий опыт'] });
  const clozeOnly = saved('бытие', { example: 'Проблема «бытие и сознание» обсуждается в философии.' });
  assert.equal(getDueAt(draft), null);
  assert.equal(isDue(draft, now), false);
  assert.equal(getDueAt(ready), ready.addedAt);
  assert.equal(isDue(clozeOnly, now), true);
  assert.deepEqual(buildSession(withWords(draft, ready, clozeOnly), setup, now).map(question => question.wordId).sort(),
    [ready.id, clozeOnly.id].sort());
});

test('FSRS separates recognition from recall and reintroduces missed cards soon', () => {
  const word = saved('редукционизм', { definitions: ['Объяснение целого через его части'] });
  const recognition = applyReview(withWords(word), word.id, 'choice', 4, 'ответ', now);
  assert.equal(recognition.words[0].recall, null);
  assert.equal(recognition.words[0].recognition?.reps, 1);
  assert.equal(getMastery(recognition.words[0]), 0);
  assert.equal(recognition.reviews[0].skill, 'recognition');

  const missed = applyReview(recognition, word.id, 'reverse', 1, 'другой термин', now);
  const updated = missed.words[0];
  assert.deepEqual(updated.recognition, recognition.words[0].recognition);
  assert.ok(updated.recall && updated.recall.due > now && updated.recall.due <= now + 30 * 60_000);
  assert.equal(missed.lookups.length, 0);
  assert.equal(missed.reviews[1].skill, 'recall');
  assert.equal(missed.reviews[1].rating, 1);
  assert.equal(getDueAt(updated), updated.recall.due);
});

test('delayed retrieval is less likely and a harder first answer is scheduled sooner', () => {
  const word = saved('полисемия', { definitions: ['Многозначность'] });
  const initial = withWords(word);
  const hard = applyReview(initial, word.id, 'flashcard', 2, '', now).words[0];
  const easy = applyReview(initial, word.id, 'flashcard', 4, '', now).words[0];
  assert.ok(hard.recall && easy.recall && hard.recall.due < easy.recall.due);
  assert.ok(getRetrievability(easy, now) > getRetrievability(easy, now + 30 * day));
});

test('weighted priority distinguishes recent ordinary use, failed reviews, and manual importance', () => {
  const often = saved('парадигма');
  const occasionally = saved('прагматика');
  const data = withWords(often, occasionally);
  data.lookups = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: `recent-${i}`, wordId: often.id, at: now - i * day })),
    { id: 'old', wordId: occasionally.id, at: now - 180 * day },
  ];
  assert.ok(getPriority(data, often, now) > getPriority(data, occasionally, now));
  assert.equal(getPriorityScores(data, now).get(often.id), getPriority(data, often, now));

  data.settings.priorityWeights = { frequency: 100, recency: 0, forgetting: 0, performance: 0, importance: 0 };
  const reviewed = applyReview(data, occasionally.id, 'flashcard', 1, '', now);
  assert.equal(getPriority(data, occasionally, now), getPriority(reviewed, occasionally, now));
  data.settings.priorityWeights = { frequency: 0, recency: 0, forgetting: 0, performance: 0, importance: 100 };
  assert.equal(getPriority(data, { ...often, manualPriority: -2 }, now), 0);
  assert.equal(getPriority(data, { ...often, manualPriority: 2 }, now), 100);
});

test('recall failures influence performance more strongly than recognition failures', () => {
  const word = saved('эпистемология', { definitions: ['Теория познания'] });
  const data = withWords(word);
  data.settings.priorityWeights = { frequency: 0, recency: 0, forgetting: 0, performance: 100, importance: 0 };
  const failedRecall = applyReview(data, word.id, 'reverse', 1, '', now);
  const failedRecognition = applyReview(data, word.id, 'choice', 1, '', now);
  assert.ok(getPriority(failedRecall, word, now) > getPriority(failedRecognition, word, now));
});

test('flashcards, reverse recall, translation and explanations use the intended saved content', () => {
  const translated = saved('trade-off', {
    directionId: 'en-ru', language: 'en', translation: 'компромисс; обмен преимуществами',
    definitions: ['Баланс между конкурирующими целями'], collectionIds: ['en'],
  });
  const russian = saved('амбивалентность', {
    definitions: ['Одновременное наличие противоположных чувств'], personalNote: 'Чувства в разные стороны',
  });
  const data = withWords(russian, translated);
  const [flashcard] = questions(data, 'flashcard', { languages: ['en'], collectionIds: ['en'] });
  assert.equal(flashcard.answer, 'компромисс');
  const [translatedQuestion] = questions(data, 'translation');
  assert.equal(translatedQuestion.wordId, translated.id);
  assert.equal(translatedQuestion.skill, 'recall');
  assert.ok(matchesAnswer(' «Обмен преимуществами!» ', translatedQuestion));
  assert.ok(!matchesAnswer('Бесплатный обед', translatedQuestion));
  const [reverse] = questions(data, 'reverse', { languages: ['ru'] });
  assert.equal(reverse.prompt, russian.definitions[0]);
  assert.equal(reverse.answer, russian.term);
  const [explain] = questions(data, 'explain', { languages: ['ru'] });
  assert.equal(explain.prompt, russian.term);
  assert.deepEqual(explain.alternatives, [russian.personalNote]);
});

test('cloze hides all exact occurrences and preserves neighboring longer words', () => {
  const word = saved('анализ', { example: 'Анализ, анализировать и анализ следует различать.' });
  const phrase = saved('точка зрения', { example: 'Это его точка  зрения, а не научный факт.' });
  const [cloze, other] = questions(withWords(word, phrase), 'cloze');
  assert.equal(cloze.prompt, '______, анализировать и ______ следует различать.');
  assert.equal(other.prompt, 'Это его ______, а не научный факт.');
  assert.ok(matchesAnswer('АНАЛИЗ', cloze));
});

test('choice uses real distinct definitions and excludes alternate correct responses', () => {
  const original = saved('когнитивный диссонанс', {
    definitions: ['Дискомфорт от несовместимых убеждений', 'Напряжение из-за противоречия'],
    tags: ['психология'], collectionIds: ['psychology'],
  });
  const related = saved('реактивное сопротивление', {
    definitions: ['Стремление восстановить ограниченную свободу'], tags: ['психология'], collectionIds: ['psychology'],
  });
  const duplicate = saved('другое слово', { definitions: [original.definitions[1]] });
  const actual = saved('атрибуция', { definitions: ['Объяснение причин поведения'], tags: ['психология'] });
  const foreign = saved('language', { definitions: ['Система знаков'], directionId: 'en-ru', language: 'en' });
  assert.equal(questions(withWords(original, related, duplicate, foreign), 'choice', { collectionIds: ['psychology'] })
    .some(question => question.wordId === original.id), false);
  const all = questions(withWords(original, related, duplicate, foreign, actual), 'choice');
  const question = all.find(item => item.wordId === original.id);
  assert.ok(question);
  assert.equal(question.skill, 'recognition');
  assert.deepEqual(new Set(question.options), new Set([original.definitions[0], related.definitions[0], actual.definitions[0]]));
});

test('choice keeps monolingual English options in English when bilingual cards are present', () => {
  const word = saved('trade-off', {
    directionId: 'en-en', language: 'en', definitions: ['A compromise between competing goals'],
  });
  const english = [
    saved('deadline', { directionId: 'en-en', language: 'en', definitions: ['The latest time for finishing a task'] }),
    saved('feedback', { directionId: 'en-en', language: 'en', definitions: ['Information about how well a task went'] }),
  ];
  const russian = saved('benchmark', {
    directionId: 'en-ru', language: 'en', definitions: ['Показатель для сравнения результатов'],
  });
  const [unavailable] = questions(withWords(word, english[0], russian), 'choice');
  assert.equal(unavailable, undefined);
  const question = questions(withWords(word, ...english, russian), 'choice').find(item => item.wordId === word.id);
  assert.ok(question);
  assert.deepEqual(new Set(question.options), new Set([word, ...english].map(item => item.definitions[0])));
});

test('choice can still use Russian definitions across the Russian source directions', () => {
  const card = saved('привычка', { directionId: 'ru-en', definitions: ['Действие, которое часто повторяется'] });
  const neighbors = [
    saved('навык', { definitions: ['Способность выполнять задачу после практики'] }),
    saved('ритуал', { definitions: ['Установленный порядок действий'] }),
  ];
  const question = questions(withWords(card, ...neighbors), 'choice').find(item => item.wordId === card.id);
  assert.ok(question);
  assert.deepEqual(new Set(question.options), new Set([card, ...neighbors].map(item => item.definitions[0])));
});

test('mixed due mode leaves proficient recall cards out while explicit choice can introduce them', () => {
  const words = [
    saved('термин', { definitions: ['Слово со специальным значением'] }),
    saved('понятие', { definitions: ['Обобщённая мысль об объекте'] }),
    saved('концепт', { definitions: ['Смысловое представление в культуре'] }),
  ];
  let data = withWords(...words);
  for (const word of words) data = applyReview(data, word.id, 'flashcard', 4, '', now);
  assert.equal(buildSession(data, { ...setup, dueOnly: true }, now).length, 0);
  assert.ok(questions(data, 'choice', { dueOnly: true }).length > 0);
});

test('choice reviews stop counting toward the due queue when distractors are removed', () => {
  const word = saved('термин', { definitions: ['Слово со специальным значением'] });
  const concept = saved('понятие', { definitions: ['Обобщённая мысль об объекте'] });
  const memory = saved('память', { definitions: ['Способность сохранять сведения'] });
  let data = withWords(word, concept, memory);
  data = applyReview(data, word.id, 'flashcard', 4, '', now);
  data = applyReview(data, word.id, 'choice', 1, '', now);
  assert.equal(getDueDates(data).get(word.id), data.words[0].recognition?.due);
  const afterDeletion = { ...data, words: data.words.filter(item => item.id !== memory.id) };
  assert.equal(getDueDates(afterDeletion).get(word.id), data.words[0].recall?.due);
});
