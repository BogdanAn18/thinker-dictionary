import { createWord, normalizeTerm, type AppData, type Collection, type Word } from '../model';
import { getStarterDeck } from './catalog';

export { getStarterDeck, STARTER_DECKS } from './catalog';
export type { StarterCard, StarterDeck } from './catalog';

function catalogCollectionId(key: string) {
  return `catalog:${key}`;
}

export function getInstalledDeck(data: AppData, key: string): Collection | undefined {
  const deck = getStarterDeck(key);
  if (!deck) return undefined;
  const catalogCopy = data.collections.find(collection => collection.id === catalogCollectionId(key));
  if (catalogCopy) return catalogCopy;

  // CSV copies retain collection names and card membership, with new collection IDs.
  const title = normalizeTerm(deck.title);
  return data.collections.find(collection => {
    const name = normalizeTerm(collection.name);
    if (name !== title && !(name.startsWith(title) && /^ \(\d+\)$/u.test(name.slice(title.length)))) return false;
    const terms = new Set(data.words
      .filter(word => word.directionId === deck.directionId && word.collectionIds.includes(collection.id))
      .map(word => normalizeTerm(word.term)));
    return deck.cards.every(([term]) => terms.has(normalizeTerm(term)));
  });
}

function collectionName(collections: Collection[], title: string) {
  const names = new Set(collections.map(collection => normalizeTerm(collection.name)));
  let name = title;
  for (let suffix = 2; names.has(normalizeTerm(name)); suffix += 1) {
    name = `${title} (${suffix})`;
  }
  return name;
}

function matchingKey(direction: string, term: string) {
  return `${direction}\0${normalizeTerm(term)}`;
}

function makeCatalogWordId(knownIds: Set<string>, collectionId: string, position: number) {
  const preferred = `${collectionId}:${position + 1}`;
  let id = preferred;
  for (let suffix = 2; knownIds.has(id); suffix += 1) {
    id = `${preferred}:${suffix}`;
  }
  knownIds.add(id);
  return id;
}

export function installDeck(data: AppData, key: string, now = Date.now()): AppData {
  const deck = getStarterDeck(key);
  if (!deck) return data;

  const installed = data.settings.installedDecks ?? [];
  const settings = installed.includes(key)
    ? data.settings
    : { ...data.settings, installedDecks: [...installed, key] };
  if (getInstalledDeck(data, key)) {
    return settings === data.settings ? data : { ...data, settings };
  }

  const collectionId = catalogCollectionId(key);
  const knownIds = new Set(data.words.map(word => word.id));
  const index = new Map(data.words.map((word, position) => [matchingKey(word.directionId, word.term), position]));
  const words = [...data.words];
  for (const [position, [term, definition, example]] of deck.cards.entries()) {
    const existingIndex = index.get(matchingKey(deck.directionId, term));
    if (existingIndex === undefined) {
      const word: Word = {
        ...createWord(term, deck.directionId, now),
        id: makeCatalogWordId(knownIds, collectionId, position),
        definitions: [definition],
        example,
        collectionIds: [collectionId],
      };
      words.push(word);
      continue;
    }

    const word = words[existingIndex];
    words[existingIndex] = {
      ...word,
      definitions: word.definitions.some(entry => entry.trim()) ? word.definitions : [definition],
      example: word.example.trim() ? word.example : example,
      collectionIds: word.collectionIds.includes(collectionId) ? word.collectionIds : [...word.collectionIds, collectionId],
      updatedAt: now,
    };
  }

  return {
    ...data,
    words,
    collections: [...data.collections, { id: collectionId, name: collectionName(data.collections, deck.title) }],
    settings,
  };
}
