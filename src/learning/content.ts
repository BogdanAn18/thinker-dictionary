import { directionFor, normalizeTerm, type QuestionType, type Skill, type Word } from '../model';

export const QUESTION_LABELS: Record<QuestionType, string> = {
  flashcard: 'Классические карточки',
  choice: 'Выбор ответа',
  reverse: 'Обратное воспроизведение',
  translation: 'Письменный перевод',
  cloze: 'Заполнение пропусков',
  explain: 'Объяснение своими словами',
};

export function skillFor(type: QuestionType): Skill {
  return type === 'choice' ? 'recognition' : 'recall';
}

export function interpretations(word: Word): string[] {
  return [...word.definitions, word.personalNote].map(value => value.trim()).filter(Boolean);
}

export function translations(word: Word): string[] {
  return word.translation.split(/[;\n]+/u).map(value => value.trim()).filter(Boolean);
}

export function flashcardAnswers(word: Word): string[] {
  const definitions = interpretations(word);
  const variants = translations(word);
  const direction = directionFor(word.directionId);
  return direction.from === direction.to ? [...definitions, ...variants] : [...variants, ...definitions];
}

const WORD_CHARACTER = /[\p{L}\p{M}\p{N}]/u;

export function clozePrompt(word: Word): string | null {
  const term = word.term.trim();
  if (!term) return null;
  const escapedTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/gu, '\\s+');
  const pattern = new RegExp(escapedTerm, 'giu');
  const example = word.example.trim();
  const prompt = example.replace(pattern, (match: string, index: number) => {
    const previous = Array.from(example.slice(Math.max(0, index - 2), index)).pop() ?? '';
    const next = String.fromCodePoint(example.codePointAt(index + match.length) ?? 0);
    return WORD_CHARACTER.test(previous) || WORD_CHARACTER.test(next) ? match : '______';
  });
  if (prompt === example) return null;
  // Hide every occurrence so that the sentence never gives away the answer.
  return prompt;
}

export function hasStudyPrompt(word: Word): boolean {
  return Boolean(word.term.trim() && (flashcardAnswers(word).length || clozePrompt(word)));
}

export function normalizeAnswer(value: string) {
  const normalized = normalizeTerm(value.replace(/[‘’]/gu, "'").replace(/([а-яё])[\u0300\u0301]/giu, '$1'));
  return normalized
    .replace(/^[\s"'«»„“”¿¡]+|[\s"'«»„“”.!?,;…]+$/gu, '') || normalized;
}
