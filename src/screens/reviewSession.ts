import type { Rating } from '../model';
import type { Question } from '../learning';

export type CheckMode = 'immediate' | 'deferred';
export type SessionPhase = 'questions' | 'checking' | 'retry' | 'results';

type Attempt = { question: Question; rating: Rating; retry: boolean };

export type ReviewSession = {
  mode: CheckMode;
  phase: SessionPhase;
  index: number;
  questions: Question[];
  responses: string[];
  retries: Question[];
  attempts: Attempt[];
};

export function newSession(questions: Question[], mode: CheckMode): ReviewSession {
  return { mode, questions, phase: 'questions', index: 0, responses: [], retries: [], attempts: [] };
}

export function recordResponse(session: ReviewSession, answer: string): ReviewSession {
  const responses = [...session.responses, answer];
  if (responses.length === session.questions.length) {
    return { ...session, responses, phase: 'checking', index: 0 };
  }
  return { ...session, responses, index: session.index + 1 };
}

export function recordRating(session: ReviewSession, question: Question, rating: Rating): ReviewSession {
  const retry = session.phase === 'retry';
  const retries = rating === 1 && !retry
    ? [...session.retries, { ...question, options: question.options.slice(1).concat(question.options.slice(0, 1)) }]
    : session.retries;
  const attempts = [...session.attempts, { question, rating, retry }];
  const queue = retry ? retries : session.questions;
  const index = session.index + 1;
  if (index < queue.length) return { ...session, index, retries, attempts };
  const phase = !retry && retries.length > 0 ? 'retry' : 'results';
  return { ...session, phase, index: 0, retries, attempts };
}
