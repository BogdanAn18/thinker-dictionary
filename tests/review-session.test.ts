import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Question } from '../src/learning';
import { newSession, recordRating, recordResponse } from '../src/screens/reviewSession';

const choice: Question = {
  id: 'a:choice', wordId: 'a', type: 'choice', skill: 'recognition',
  prompt: 'Амбивалентность', answer: 'Сочетание противоположных чувств', alternatives: [],
  options: ['Сочетание противоположных чувств', 'Изменение настроения', 'Подчинение правилу'],
};
const flashcard: Question = {
  id: 'b:flashcard', wordId: 'b', type: 'flashcard', skill: 'recall',
  prompt: 'Гипотеза', answer: 'Проверяемое предположение', alternatives: [], options: [],
};

test('immediate checking retries a failed question after the initial queue and changes option order', () => {
  const initial = newSession([choice, flashcard], 'immediate');
  const failed = recordRating(initial, choice, 1);
  assert.equal(failed.phase, 'questions');
  assert.equal(failed.index, 1);
  assert.equal(failed.retries[0].wordId, choice.wordId);
  assert.notEqual(failed.retries[0].options[0], choice.options[0]);
  const retrying = recordRating(failed, flashcard, 3);
  assert.equal(retrying.phase, 'retry');
  const done = recordRating(retrying, retrying.retries[0], 1);
  assert.equal(done.phase, 'results');
  assert.equal(done.retries.length, 1);
  assert.deepEqual(done.attempts.map(attempt => attempt.retry), [false, false, true]);
});

test('deferred checking holds distinct responses without review events until grading', () => {
  const initial = newSession([choice, flashcard], 'deferred');
  const one = recordResponse(initial, choice.options[1]);
  assert.equal(one.phase, 'questions');
  const collected = recordResponse(one, '');
  assert.equal(collected.phase, 'checking');
  assert.equal(collected.index, 0);
  assert.equal(collected.attempts.length, 0);
  assert.deepEqual(collected.responses, [choice.options[1], '']);
  const checked = recordRating(collected, choice, 1);
  assert.equal(checked.phase, 'checking');
  assert.equal(checked.index, 1);
  const retrying = recordRating(checked, flashcard, 4);
  assert.equal(retrying.phase, 'retry');
  const done = recordRating(retrying, retrying.retries[0], 3);
  assert.equal(done.phase, 'results');
  assert.deepEqual(done.attempts.map(attempt => attempt.rating), [1, 4, 3]);
});
