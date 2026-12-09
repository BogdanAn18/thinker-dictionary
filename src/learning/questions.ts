import { directionFor, normalizeTerm, type AppData, type QuestionType, type Skill, type Word } from '../model';
import { clozePrompt, flashcardAnswers, interpretations, normalizeAnswer, QUESTION_LABELS, skillFor, translations } from './content';
import { getPriorityScores } from './priority';
import { getDueAt, getSkillDueAt } from './scheduler';

export type Question = {
  id: string;
  wordId: string;
  type: QuestionType;
  skill: Skill;
  prompt: string;
  answer: string;
  alternatives: string[];
  options: string[];
};

export type SessionConfig = {
  collectionIds: string[];
  languages: string[];
  count: number;
  types: QuestionType[];
  dueOnly: boolean;
};

type Exercise = {
  type: QuestionType;
  prompt: string;
  answers: string[];
};

type Definition = {
  word: Word;
  text: string;
  normalized: string;
  tokens: Set<string>;
};

type Results = { difficulty: number; weight: number };

const BASE_WEIGHTS: Record<QuestionType, number> = {
  flashcard: 2.8,
  choice: 1.6,
  reverse: 3.2,
  translation: 3.4,
  cloze: 3.2,
  explain: 3,
};
const QUESTION_TYPES = Object.keys(QUESTION_LABELS) as QuestionType[];
const REVIEW_HALF_LIFE = 30 * 24 * 60 * 60 * 1000;

function uniqueAnswers(answers: string[]): string[] {
  const accepted = new Map<string, string>();
  for (const answer of answers) {
    const key = normalizeAnswer(answer);
    if (key && !accepted.has(key)) accepted.set(key, answer);
  }
  return [...accepted.values()];
}

function tokens(text: string): Set<string> {
  return new Set(text.match(/[\p{L}\p{M}\p{N}]+/gu)?.filter(token => token.length > 2) ?? []);
}

function overlap(left: Set<string>, right: Set<string>): number {
  let matches = 0;
  for (const token of left) if (right.has(token)) matches++;
  return matches;
}

function similarDefinitions(left: Set<string>, right: Set<string>): boolean {
  const shared = overlap(left, right);
  return shared >= 2 && shared / (left.size + right.size - shared) >= 0.75;
}

function definitionGroup(word: Word, text: string): string {
  const { to } = directionFor(word.directionId);
  let answerLanguage = to;
  if (to === 'ru' || to === 'en') {
    // A bilingual card may keep a definition in either language.
    const cyrillic = text.match(/[а-яё]/giu)?.length ?? 0;
    const latin = text.match(/[a-z]/giu)?.length ?? 0;
    if (cyrillic !== latin) answerLanguage = cyrillic > latin ? 'ru' : 'en';
  }
  return `${word.language}:${answerLanguage}`;
}

function definitionsByLanguage(words: Word[]): Map<string, Definition[]> {
  const entries = new Map<string, Definition[]>();
  for (const word of words) {
    const [text] = interpretations(word);
    if (!text) continue;
    const normalized = normalizeAnswer(text);
    const definition = { word, text, normalized, tokens: tokens(normalized) };
    const key = definitionGroup(word, text);
    const group = entries.get(key);
    if (group) group.push(definition);
    else entries.set(key, [definition]);
  }
  return entries;
}

function* distractors(word: Word, answers: string[], group: Definition[]): Generator<Definition> {
  const term = normalizeTerm(word.term);
  const equivalentTerms = new Set([term, ...word.synonyms.map(normalizeTerm)]);
  const excluded = new Set(answers.map(normalizeAnswer));
  const answerTokens = answers.map(answer => tokens(normalizeAnswer(answer)));
  for (const entry of group) {
    if (entry.word.id === word.id || equivalentTerms.has(normalizeTerm(entry.word.term))
        || entry.word.synonyms.some(synonym => normalizeTerm(synonym) === term)) continue;
    if (excluded.has(entry.normalized) || answerTokens.some(set => similarDefinitions(set, entry.tokens))) continue;
    excluded.add(entry.normalized);
    yield entry;
  }
}

function hasDistractors(word: Word, answers: string[], group: Definition[]): boolean {
  const available = distractors(word, answers, group);
  return !available.next().done && !available.next().done;
}

export function getDueDates(data: AppData): Map<string, number | null> {
  const choiceComesFirst = (word: Word) => word.recognition && word.recognition.due < getSkillDueAt(word, 'recall');
  const definitions = data.words.some(choiceComesFirst) ? definitionsByLanguage(data.words) : null;
  return new Map(data.words.map(word => {
    const answers = choiceComesFirst(word) ? interpretations(word) : [];
    const group = answers.length ? definitions?.get(definitionGroup(word, answers[0])) ?? [] : [];
    const choiceAvailable = Boolean(answers.length && hasDistractors(word, answers, group));
    return [word.id, getDueAt(word, choiceAvailable)];
  }));
}

function bestDistractors(word: Word, answers: string[], group: Definition[], random: () => number): string[] {
  const categories = new Set(word.collectionIds);
  const tags = new Set(word.tags.map(normalizeTerm));
  const primary = tokens(normalizeAnswer(answers[0]));
  const ranked = Array.from(distractors(word, answers, group), entry => ({
    ...entry,
    proximity: (entry.word.directionId === word.directionId ? 5 : 0)
      + 4 * overlap(categories, new Set(entry.word.collectionIds))
      + 3 * overlap(tags, new Set(entry.word.tags.map(normalizeTerm)))
      + 2 * overlap(primary, entry.tokens)
      - Math.abs(Math.log((primary.size + 1) / (entry.tokens.size + 1)))
      + random() / 4,
  }));
  return ranked.sort((left, right) => right.proximity - left.proximity).slice(0, 3).map(entry => entry.text);
}

function shuffled<T>(values: T[], random: () => number): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.min(index, Math.floor(random() * (index + 1)));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function availableExercises(word: Word, types: Set<QuestionType>, group: Definition[]): Exercise[] {
  const exercises: Exercise[] = [];
  const definitions = interpretations(word);
  if (types.has('flashcard')) {
    const answers = flashcardAnswers(word);
    if (answers.length) exercises.push({ type: 'flashcard', prompt: word.term, answers });
  }
  if (definitions.length) {
    if (types.has('choice') && hasDistractors(word, definitions, group)) {
      exercises.push({ type: 'choice', prompt: word.term, answers: definitions });
    }
    if (types.has('reverse')) {
      exercises.push({ type: 'reverse', prompt: definitions[0], answers: [word.term] });
    }
    if (types.has('explain')) exercises.push({ type: 'explain', prompt: word.term, answers: definitions });
  }
  if (types.has('translation')) {
    const direction = directionFor(word.directionId);
    const answers = translations(word);
    if (direction.from !== direction.to && answers.length) {
      exercises.push({ type: 'translation', prompt: word.term, answers });
    }
  }
  if (types.has('cloze')) {
    const prompt = clozePrompt(word);
    if (prompt) exercises.push({ type: 'cloze', prompt, answers: [word.term] });
  }
  return exercises;
}

function recentResults(data: AppData, now: number): Map<string, Results> {
  const results = new Map<string, Results>();
  for (const review of data.reviews) {
    const key = `${review.wordId}:${review.type}`;
    const weight = Math.pow(2, -Math.max(0, now - review.at) / REVIEW_HALF_LIFE);
    const current = results.get(key) ?? { difficulty: 0, weight: 0 };
    current.difficulty += (4 - review.rating) / 3 * weight;
    current.weight += weight;
    results.set(key, current);
  }
  return results;
}

function selectExercise(
  word: Word,
  options: Exercise[],
  results: Map<string, Results>,
  usage: Map<QuestionType, number>,
  random: () => number,
): Exercise {
  if (options.length === 1) return options[0];
  const weights = options.map(({ type }) => {
    const result = results.get(`${word.id}:${type}`);
    const difficulty = result ? result.difficulty / (1 + result.weight) : 0;
    const novelty = !result ? 0.1 : 0;
    return BASE_WEIGHTS[type] * (1 + difficulty + novelty) / (1 + (usage.get(type) ?? 0) * 0.12);
  });
  let target = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [index, weight] of weights.entries()) {
    target -= weight;
    if (target < 0) return options[index];
  }
  return options[options.length - 1];
}

export function buildSession(
  data: AppData,
  config: SessionConfig,
  now = Date.now(),
  random = Math.random,
): Question[] {
  const size = Math.floor(config.count);
  if (!Number.isFinite(size) || size < 1) return [];
  const languages = new Set(config.languages);
  const collections = new Set(config.collectionIds);
  const types = new Set(config.types.length ? config.types : QUESTION_TYPES);
  const mixed = types.size > 1;
  const priority = getPriorityScores(data, now);
  const results = recentResults(data, now);
  const definitions = types.has('choice') ? definitionsByLanguage(data.words) : new Map<string, Definition[]>();
  const words = data.words
    .filter(word => word.term.trim()
      && (!languages.size || languages.has(word.language))
      && (!collections.size || word.collectionIds.some(id => collections.has(id))))
    .sort((left, right) => (priority.get(right.id) ?? 0) - (priority.get(left.id) ?? 0) || left.addedAt - right.addedAt);

  const questions: Question[] = [];
  const usage = new Map<QuestionType, number>();
  for (const word of words) {
    const firstDefinition = definitions.size ? interpretations(word)[0] : undefined;
    const group = firstDefinition ? definitions.get(definitionGroup(word, firstDefinition)) ?? [] : [];
    const available = availableExercises(word, types, group).filter(({ type }) => {
      if (!config.dueOnly) return true;
      const skill = skillFor(type);
      if (mixed && skill === 'recognition' && !word.recognition) return getSkillDueAt(word, 'recall') <= now;
      return getSkillDueAt(word, skill) <= now;
    });
    if (!available.length) continue;

    const { type, prompt, answers } = selectExercise(word, available, results, usage, random);
    const [answer, ...alternatives] = uniqueAnswers(answers);
    const options = type === 'choice' ? shuffled([answer, ...bestDistractors(word, answers, group, random)], random) : [];
    questions.push({ id: `${word.id}:${type}`, wordId: word.id, type, skill: skillFor(type), prompt, answer, alternatives, options });
    usage.set(type, (usage.get(type) ?? 0) + 1);
    if (questions.length >= size) break;
  }
  return questions;
}

export function matchesAnswer(answer: string, question: Question): boolean {
  const normalized = normalizeAnswer(answer);
  return Boolean(normalized) && [question.answer, ...question.alternatives].some(value => normalizeAnswer(value) === normalized);
}
