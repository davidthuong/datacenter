import LessonCWorkbench from '../c/Workbench';
import type { LessonWorkbenchProps } from '../types';
import type { Action, State } from './types';

export default function LessonGWorkbench(props: LessonWorkbenchProps<State, Action>) {
  return <LessonCWorkbench {...(props as LessonWorkbenchProps<any, any>)} variant="g" />;
}
