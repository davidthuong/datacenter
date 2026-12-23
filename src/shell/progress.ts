import type { LessonDefinition, PersistedLessonProgress } from '../lessons/types';

export const PERSISTENCE_VERSION = 1;

export type HintLevels = Record<string, number>;

export interface LoadedProgress<S, A> {
  state: S;
  actions: A[];
  /** Cumulative number of hint levels opened across all hint sets. */
  hintsUsed: number;
  /** Number of levels opened for each state-dependent hint set. */
  hintLevels: HintLevels;
  valid: boolean;
}

export function hintSetKey(hints: string[]): string {
  return hints.join('\u001f');
}

function nonNegativeInteger(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0;
}

function readHintLevels(value: unknown): HintLevels {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .filter(([key, level]) => typeof key === 'string' && Number.isFinite(Number(level)))
    .map(([key, level]) => [key, nonNegativeInteger(level)]));
}

export function loadProgress<S, A>(lesson: LessonDefinition<S, A>, storage: Storage = window.localStorage): LoadedProgress<S, A> {
  const fresh = { state: lesson.createState(), actions: [] as A[], hintsUsed: 0, hintLevels: {}, valid: true };
  try {
    const raw = storage.getItem(lesson.storageKey);
    if (!raw) return fresh;
    const parsed = JSON.parse(raw) as PersistedLessonProgress<unknown>;
    if (parsed.version !== PERSISTENCE_VERSION || !Array.isArray(parsed.actions) || !parsed.actions.every(lesson.isAction)) {
      return { ...fresh, valid: false };
    }
    let state = lesson.createState();
    const actions: A[] = [];
    for (const action of parsed.actions) {
      const transition = lesson.apply(state, action);
      if (!transition.ok) return { ...fresh, valid: false };
      state = transition.state;
      actions.push(action);
    }
    const hints = lesson.hints(state);
    const hintLevels = readHintLevels(parsed.hintLevels);
    const cumulative = parsed.hintsUsed === undefined
      ? Object.values(hintLevels).reduce((total, level) => total + level, 0)
      : nonNegativeInteger(parsed.hintsUsed);
    if (Object.keys(hintLevels).length === 0 && cumulative > 0) {
      hintLevels[hintSetKey(hints)] = Math.min(hints.length, cumulative);
    }
    return { state, actions, hintsUsed: cumulative, hintLevels, valid: true };
  } catch {
    return { ...fresh, valid: false };
  }
}

export function saveProgress<S, A>(lesson: LessonDefinition<S, A>, actions: A[], hintsUsed: number, storage: Storage = window.localStorage, hintLevels: HintLevels = {}): void {
  try {
    storage.setItem(lesson.storageKey, JSON.stringify({ version: PERSISTENCE_VERSION, actions, hintsUsed, hintLevels }));
  } catch {
    // The lesson remains usable if storage is disabled or full.
  }
}

export type LessonStatus = 'chưa làm' | 'đang làm' | 'đạt' | 'chưa đạt';

export function getLessonStatus<S, A>(lesson: LessonDefinition<S, A>, storage: Storage = window.localStorage): LessonStatus {
  const progress = loadProgress(lesson, storage);
  if (progress.actions.length === 0) return 'chưa làm';
  if (!lesson.isClosed(progress.state)) return 'đang làm';
  return lesson.evaluate(progress.state).passed ? 'đạt' : 'chưa đạt';
}
