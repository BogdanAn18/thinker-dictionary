import { createEmptyCard, fsrs, type Card } from 'ts-fsrs';
import { makeId, type AppData, type QuestionType, type Rating, type Review, type Schedule, type Skill, type Word } from '../model';
import { hasStudyPrompt, interpretations, skillFor } from './content';

const scheduler = fsrs({ request_retention: 0.9, enable_fuzz: false });

function toSchedule(card: Card): Schedule {
  return { ...card, due: card.due.getTime(), last_review: card.last_review?.getTime() };
}

export function getSkillDueAt(word: Word, skill: Skill): number {
  return word[skill]?.due ?? word.addedAt;
}

export function getDueAt(word: Word, recognitionReady = true): number | null {
  if (!hasStudyPrompt(word)) return null;
  const recallDue = getSkillDueAt(word, 'recall');
  if (recognitionReady && word.recognition && interpretations(word).length) return Math.min(recallDue, word.recognition.due);
  return recallDue;
}

export function isDue(word: Word, now = Date.now()): boolean {
  const due = getDueAt(word);
  return due !== null && due <= now;
}

export function getRetrievability(word: Word, now = Date.now(), skill: Skill = 'recall'): number {
  const schedule = word[skill];
  if (schedule?.last_review === undefined || schedule.stability <= 0) return 0;
  return scheduler.get_retrievability(schedule, now, false);
}

export function getMastery(word: Word): number {
  const stability = word.recall?.stability ?? 0;
  return Math.round(100 * Math.min(1, Math.log1p(stability) / Math.log1p(90)));
}

export function applyReview(
  data: AppData,
  wordId: string,
  type: QuestionType,
  rating: Rating,
  answer: string,
  now = Date.now(),
): AppData {
  const word = data.words.find(item => item.id === wordId);
  if (!word) return data;

  const skill = skillFor(type);
  const previous = word[skill];
  const at = Math.max(now, previous?.last_review ?? now);
  const { card } = scheduler.next(previous ?? createEmptyCard(at), at, rating);
  const review: Review = { id: makeId(), wordId, at, type, skill, rating, answer };
  return {
    ...data,
    words: data.words.map(item => item.id === wordId ? { ...item, [skill]: toSchedule(card) } : item),
    reviews: [...data.reviews, review],
  };
}
