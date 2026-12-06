import type { AppData, Lookup, PriorityWeights, Review, Word } from '../model';
import { getRetrievability } from './scheduler';

const DAY = 24 * 60 * 60 * 1000;

type PriorityEvidence = {
  exposure: number;
  lastEncounter?: number;
  reviewWeight: number;
  weightedDifficulty: number;
};

function evidenceForWord(): PriorityEvidence {
  return { exposure: 0, reviewWeight: 1, weightedDifficulty: 0.25 };
}

function recency(at: number, now: number, halfLife: number): number {
  return Math.pow(2, -Math.max(0, now - at) / (DAY * halfLife));
}

function addEncounter(evidence: PriorityEvidence, { at }: Lookup, now: number) {
  evidence.exposure += recency(at, now, 14);
  evidence.lastEncounter = Math.max(evidence.lastEncounter ?? at, at);
}

function addReview(evidence: PriorityEvidence, review: Review, now: number) {
  const weight = recency(review.at, now, 30) * (review.skill === 'recall' ? 1 : 0.35);
  evidence.reviewWeight += weight;
  evidence.weightedDifficulty += weight * (4 - review.rating) / 3;
}

function score(word: Word, evidence: PriorityEvidence, weights: PriorityWeights, now: number): number {
  const factors: PriorityWeights = {
    frequency: 1 - Math.pow(2, -evidence.exposure / 3),
    recency: evidence.lastEncounter === undefined ? 0 : recency(evidence.lastEncounter, now, 7),
    forgetting: word.recall?.reps ? 1 - getRetrievability(word, now) : 0.5,
    performance: evidence.weightedDifficulty / evidence.reviewWeight,
    importance: (Math.min(2, Math.max(-2, word.manualPriority)) + 2) / 4,
  };
  let weightedSum = 0;
  let totalWeight = 0;
  for (const factor of Object.keys(factors) as (keyof PriorityWeights)[]) {
    const weight = Math.max(0, weights[factor]);
    weightedSum += factors[factor] * weight;
    totalWeight += weight;
  }
  return totalWeight ? Math.round(100 * weightedSum / totalWeight) : 0;
}

export function getPriority(data: AppData, word: Word, now = Date.now()): number {
  const evidence = evidenceForWord();
  for (const encounter of data.lookups) if (encounter.wordId === word.id) addEncounter(evidence, encounter, now);
  for (const review of data.reviews) if (review.wordId === word.id) addReview(evidence, review, now);
  return score(word, evidence, data.settings.priorityWeights, now);
}

export function getPriorityScores(data: AppData, now = Date.now()): Map<string, number> {
  const evidence = new Map(data.words.map(word => [word.id, evidenceForWord()]));
  for (const encounter of data.lookups) {
    const entry = evidence.get(encounter.wordId);
    if (entry) addEncounter(entry, encounter, now);
  }
  for (const review of data.reviews) {
    const entry = evidence.get(review.wordId);
    if (entry) addReview(entry, review, now);
  }
  return new Map(data.words.map(word => [word.id, score(word, evidence.get(word.id)!, data.settings.priorityWeights, now)]));
}
