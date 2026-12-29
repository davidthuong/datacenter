import type { ComponentType, ReactNode } from 'react';

export type LessonId = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i';

export interface LessonCriterion {
  id: string;
  label: string;
  passed: boolean;
  reasons: string[];
}

export interface LessonEvaluation {
  passed: boolean;
  criteria: LessonCriterion[];
}

export interface LessonCommandResult<S, A> {
  state: S;
  output: string;
  events: unknown[];
  ok: boolean;
  action?: A;
  ui?: string;
  prompt?: string;
}

export interface LessonTicketField {
  label: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
}

export interface LessonTicket {
  id: string;
  title: string;
  description: string;
  meta: { label: string; value: string }[];
  fields?: LessonTicketField[];
}

export interface LessonWorkbenchProps<S, A> {
  state: S;
  prompt: string;
  feedback: string;
  ticket?: LessonTicket;
  dispatch: (action: A) => void;
  command: (line: string) => LessonCommandResult<S, A>;
  notify: (message: string) => void;
  onRequestReset: () => void;
  /** Optional shell controls used by workbenches that have a viewport mode. */
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onBackToLessons?: () => void;
  hintContent?: ReactNode;
}

export interface LessonDefinition<S, A> {
  id: LessonId;
  title: string;
  shortSummary: string;
  summary?: string;
  heroTitle?: ReactNode;
  heroSummary?: string;
  heroReadout?: (state: S) => { label: string; value: string; detail?: string } | null;
  storageKey: string;
  createState: () => S;
  apply: (state: S, action: A) => { state: S; events: unknown[]; ok: boolean };
  isAction: (value: unknown) => value is A;
  evaluate: (state: S) => LessonEvaluation;
  runCommand?: (state: S, line: string) => LessonCommandResult<S, A>;
  prompt: (state: S) => string;
  isClosed: (state: S) => boolean;
  hints: (state: S) => string[];
  Workbench: ComponentType<LessonWorkbenchProps<S, A>>;
  ticket?: (state: S) => LessonTicket;
  resultExtra?: (state: S) => ReactNode;
  replay?: (input: unknown) => { state: S; valid: boolean };
}

export interface PersistedLessonProgress<A> {
  version: number;
  actions: A[];
  /** Cumulative number of hint levels opened across all hint sets. */
  hintsUsed?: number;
  /** Number of levels opened for each state-dependent hint set. */
  hintLevels?: Record<string, number>;
}
