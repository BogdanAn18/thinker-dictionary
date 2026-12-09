import assert from 'node:assert/strict';
import test from 'node:test';
import { getInstalledDeck, installDeck, STARTER_DECKS } from '../src/decks';
import { createWord, emptyData } from '../src/model';

test('starter decks preserve a card already in the dictionary and add no lookup history', () => {
  const deck = STARTER_DECKS[0];
  const [term] = deck.cards[0];
  const current = emptyData();
  const personal = {
    ...createWord(term, deck.directionId, 100),
    id: 'my-card', definitions: ['Моя формулировка'], example: 'Мой пример',
  };
  current.words.push(personal);
  current.lookups.push({ id: 'previous-lookup', wordId: personal.id, at: 101 });

  const next = installDeck(current, deck.key, 102);
  const installed = getInstalledDeck(next, deck.key);
  assert.ok(installed);
  assert.equal(next.words.length, deck.cards.length);
  assert.equal(next.words[0].id, personal.id);
  assert.deepEqual(next.words[0].definitions, personal.definitions);
  assert.equal(next.words[0].example, personal.example);
  assert.deepEqual(next.words[0].collectionIds, [installed.id]);
  assert.deepEqual(next.lookups, current.lookups);
  assert.equal(installDeck(next, deck.key), next);
});
