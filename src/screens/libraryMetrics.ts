import { getDueDates } from '../learning';
import type { AppData, Lookup, Review, Word } from '../model';

export function countLookups(lookups: Lookup[]) {
  const counts = new Map<string, number>();
  for (const lookup of lookups) counts.set(lookup.wordId, (counts.get(lookup.wordId) ?? 0) + 1);
  return counts;
}

export function startOfDay(time: number) {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function offsetDays(time: number, days: number) {
  const date = new Date(time);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

function countAnswers(reviews: Review[]) {
  let recalled = 0;
  let recallTotal = 0;
  let recognized = 0;
  let recognitionTotal = 0;
  const byWord = new Map<string, { failures: number; total: number }>();

  for (const review of reviews) {
    if (review.skill === 'recall') {
      recallTotal += 1;
      if (review.rating > 1) recalled += 1;
      const word = byWord.get(review.wordId) ?? { failures: 0, total: 0 };
      word.failures += Number(review.rating === 1);
      word.total += 1;
      byWord.set(review.wordId, word);
    } else {
      recognitionTotal += 1;
      if (review.rating > 1) recognized += 1;
    }
  }

  return { recalled, recallTotal, recognized, recognitionTotal, byWord };
}

export type ChartPoint = {
  date: number;
  endDate?: number;
  value: number | null;
  sample?: number;
};

export function buildStatistics(data: AppData, range: number, now: number) {
  const today = startOfDay(now);
  const dueDates = getDueDates(data);
  const lookups = countLookups(data.lookups);
  const lookupRanking = data.words
    .map(word => ({ word, count: lookups.get(word.id) ?? 0 }))
    .filter(row => row.count > 0)
    .sort((a, b) => b.count - a.count || a.word.term.localeCompare(b.word.term, 'ru'));

  const allAnswers = countAnswers(data.reviews);
  const difficult = data.words
    .map(word => ({ word, ...allAnswers.byWord.get(word.id) }))
    .filter((row): row is { word: Word; failures: number; total: number } => !!row.failures)
    .sort((a, b) => b.failures - a.failures || b.failures / b.total - a.failures / a.total);
  const categoryCounts = new Map(data.collections.map(collection => [collection.id, 0]));
  const additionsByDay = new Map<number, number>();
  const recallByDay = new Map<number, { success: number; total: number }>();
  const upcoming = new Map<number, number>();
  let studying = 0;
  let due = 0;

  for (const word of data.words) {
    const day = startOfDay(word.addedAt);
    additionsByDay.set(day, (additionsByDay.get(day) ?? 0) + 1);
    if ((word.recall?.reps ?? 0) + (word.recognition?.reps ?? 0) > 0) studying += 1;
    for (const id of new Set(word.collectionIds)) {
      if (categoryCounts.has(id)) categoryCounts.set(id, (categoryCounts.get(id) ?? 0) + 1);
    }
    const next = dueDates.get(word.id) ?? null;
    if (next === null) continue;
    if (next <= now) due += 1;
    const reviewDay = Math.max(today, startOfDay(next));
    upcoming.set(reviewDay, (upcoming.get(reviewDay) ?? 0) + 1);
  }

  for (const review of data.reviews) {
    if (review.skill !== 'recall') continue;
    const day = startOfDay(review.at);
    const counts = recallByDay.get(day) ?? { success: 0, total: 0 };
    counts.total += 1;
    counts.success += Number(review.rating > 1);
    recallByDay.set(day, counts);
  }

  const additions: ChartPoint[] = [];
  const recall: ChartPoint[] = [];
  const daysPerPoint = range > 14 ? 5 : 1;
  for (let daysAgo = range - 1; daysAgo >= 0; daysAgo -= daysPerPoint) {
    const date = offsetDays(today, -daysAgo);
    const daysInPoint = Math.min(daysAgo + 1, daysPerPoint);
    const endDate = daysInPoint > 1 ? offsetDays(date, daysInPoint - 1) : undefined;
    let newWords = 0;
    let success = 0;
    let total = 0;
    for (let dayOffset = 0; dayOffset < daysInPoint; dayOffset += 1) {
      const currentDay = offsetDays(date, dayOffset);
      newWords += additionsByDay.get(currentDay) ?? 0;
      const answerCounts = recallByDay.get(currentDay);
      success += answerCounts?.success ?? 0;
      total += answerCounts?.total ?? 0;
    }
    additions.push({ date, endDate, value: newWords });
    recall.push({ date, endDate, value: total ? Math.round(100 * success / total) : null, sample: total || undefined });
  }

  const forecast: ChartPoint[] = Array.from({ length: 7 }, (_, index) => {
    const date = offsetDays(today, index);
    return { date, value: upcoming.get(date) ?? 0 };
  });

  return {
    total: data.words.length,
    studying,
    due,
    additions,
    recall,
    forecast,
    recalled: allAnswers.recalled,
    recallTotal: allAnswers.recallTotal,
    recognized: allAnswers.recognized,
    recognitionTotal: allAnswers.recognitionTotal,
    lookupRanking,
    difficult,
    collections: data.collections.map(collection => ({
      ...collection,
      count: categoryCounts.get(collection.id) ?? 0,
    })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru')),
  };
}
