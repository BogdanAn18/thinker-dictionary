import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PracticePreset } from '../src/model';
import { presetFilters } from '../src/screens/reviewPresets';

const preset: PracticePreset = {
  id: 'evening', name: 'Английский на вечер', dueOnly: false,
  collectionIds: ['today', 'discarded'], languages: ['en'], types: ['translation'],
  count: 7, checkMode: 'deferred',
};

test('restoring a preset keeps each setting and any remaining selected deck', () => {
  assert.deepEqual(presetFilters(preset, [{ id: 'today', name: 'Сегодня' }]), {
    dueOnly: false, collectionIds: ['today'], languages: ['en'], types: ['translation'], count: 7, checkMode: 'deferred',
  });
  assert.deepEqual(preset.collectionIds, ['today', 'discarded']);
});

test('a deleted scope stays distinct from a preset deliberately saved for all decks', () => {
  assert.equal(presetFilters(preset, []), null);
  assert.deepEqual(presetFilters({ ...preset, collectionIds: [] }, [])?.collectionIds, []);
});
