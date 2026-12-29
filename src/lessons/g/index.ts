import { createElement, Fragment } from 'react';
import type { LessonDefinition } from '../types';
import { apply, createState, evaluate, hints, isAction, isClosed, prompt, replayProgress, runCommand } from './engine';
import type { Action, State } from './types';
import LessonGWorkbench from './Workbench';

export const lessonG: LessonDefinition<State, Action> = {
  id: 'g',
  title: 'Bài G · Cắt điện nhánh A',
  shortSummary: 'Chuẩn bị rack R01 để cắt nhánh A an toàn, theo dõi trong lúc bảo trì và đưa hệ thống về như cũ.',
  heroTitle: createElement(Fragment, null, 'Cắt điện nhánh A', createElement('br'), createElement('em', null, 'giữ rack chạy an toàn.')),
  heroSummary: 'Đọc phiếu thay đổi, đối chiếu nguồn thật, chuẩn bị nhánh B rồi phối hợp với thợ điện.',
  storageKey: 'nebula-training-progress-g',
  createState,
  apply,
  isAction,
  evaluate,
  runCommand,
  prompt,
  isClosed,
  hints,
  Workbench: LessonGWorkbench,
  replay: (input) => replayProgress(input),
  ticket: () => ({
    id: 'CHG-2026-0244',
    title: 'Chuẩn bị cắt nhánh A của rack R01',
    description: 'Tối nay thợ điện thay aptomat đầu nguồn của nhánh A, rack R01. Mỗi PDU có aptomat 16 A, không để quá 80% (12,8 A). SRV-BACKUP01 được phép tắt trong lúc bảo trì; sáu máy còn lại phải chạy liên tục. Xong việc, mọi máy đủ hai nhánh theo hồ sơ và đang chạy.',
    meta: [
      { label: 'Rack', value: 'R01' },
      { label: 'Điện', value: 'Mỗi PDU có aptomat 16 A · giới hạn 80% là 12,8 A' },
      { label: 'Trong bảo trì', value: 'BACKUP01 được phép tắt; sáu máy còn lại phải chạy' },
      { label: 'Kết thúc', value: 'Mọi máy đủ hai nhánh theo hồ sơ và đang chạy' },
    ],
  }),
};

export * from './engine';
export * from './types';
export * from './scenario';
export { default as scenario } from './scenario';
