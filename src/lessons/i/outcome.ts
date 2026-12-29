import type { Action, State } from './types';

/** What an action did: `message` is the line the learner sees, `output` what the terminal prints when that differs. */
export interface Outcome { ok: boolean; message: string; output?: string }

export const done = (message: string, output?: string): Outcome => ({ ok: true, message, ...(output === undefined ? {} : { output }) });
export const refuse = (message: string): Outcome => ({ ok: false, message });

/** One function per action type. It may change the state it gets, but only after every reason to refuse is ruled out. */
export type Handlers<T extends Action['type']> = { [K in T]: (state: State, action: Action & { type: K }) => Outcome };
