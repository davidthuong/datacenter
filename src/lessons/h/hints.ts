import type { Action, State } from './types';

/** PART 3 replaces this. */
export function nextStep(_state: State): { hints: [string, string, string]; actions: Action[] } {
  return { hints: ['Gợi ý mức 1.', 'Gợi ý mức 2.', 'Gợi ý mức 3.'], actions: [] };
}

export const hints = (state: State): string[] => nextStep(state).hints;
