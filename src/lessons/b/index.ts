import { createElement, Fragment } from 'react';
import type { LessonDefinition } from '../types';
import { apply, createState, evaluate as evaluateB, hints, isAction, replayProgress, runCommand } from './engine';
import type { Action, State } from './types';
import LessonBWorkbench from './Workbench';

export const lessonB: LessonDefinition<State, Action> = {
  id: 'b',
  title: 'Bài B · Web nội bộ báo lỗi',
  shortSummary: 'Từ một ticket mơ hồ, tìm nguyên nhân gốc trên server Linux.',
  heroTitle: createElement(Fragment, null, 'Web nội bộ', createElement('br'), createElement('em', null, 'đang báo lỗi.')),
  heroSummary: 'Đi từ ticket mơ hồ tới nguyên nhân gốc bằng terminal và quan sát có chủ đích, rồi xử lý sao cho lỗi không lặp lại.',
  storageKey: 'nebula-training-progress-b',
  createState,
  apply,
  isAction,
  evaluate: (state) => ({ ...evaluateB(state), criteria: evaluateB(state).criteria.map((criterion) => ({ ...criterion, label: criterion.label.toUpperCase() })) }),
  runCommand,
  prompt: (state) => state.connection === 'pc' ? 'helpdesk@pc-hd07:~$ ' : `admin@srv-web01:${state.cwd}$ `,
  isClosed: (state) => state.ticket.status === 'closed',
  hints,
  Workbench: LessonBWorkbench,
  replay: (input) => replayProgress(input),
  ticket: (_state) => ({
    id: 'INC-2026-0107',
    title: 'Intranet báo lỗi khi gửi đơn nghỉ phép',
    description: 'Em vào http://intranet.nebula.lan để xin nghỉ phép thì báo lỗi.',
    meta: [
      { label: 'Máy xuất phát', value: 'helpdesk@pc-hd07' },
      { label: 'Đích kiểm tra', value: 'intranet.nebula.lan' },
      { label: 'Server', value: 'srv-web01 · 10.20.30.21' },
    ],
  }),
  resultExtra: (state) => `Dịch vụ bị gián đoạn thêm ${state.sshDowntimeMinutes} phút do reboot${state.rebooted ? '.' : ' (không reboot trong ca an toàn).'}`,
};

export { default as scenario } from './scenario';
export * from './engine';
export * from './types';
