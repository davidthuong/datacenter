import { createElement, Fragment } from 'react';
import type { LessonDefinition } from '../types';
import { apply, createState, evaluate, hints, isAction, isClosed, prompt, replayProgress, runCommand } from './engine';
import type { Action, State } from './types';
import LessonFWorkbench from './Workbench';

export const lessonF: LessonDefinition<State, Action> = {
  id: 'f',
  title: 'Bài F · Sáng nay mất mạng',
  shortSummary: 'Vài máy mất mạng sau một đêm dời dây: tìm nguyên nhân ở rack và trên switch, sửa về đúng hồ sơ.',
  heroTitle: createElement(Fragment, null, 'Sáng nay mất mạng', createElement('br'), createElement('em', null, 'tìm lỗi, sửa đúng.')),
  heroSummary: 'Đối chiếu giám sát, hồ sơ đấu nối và cấu hình switch; sửa từng chỗ mà không làm gián đoạn máy đang chạy tốt.',
  storageKey: 'nebula-training-progress-f',
  createState,
  apply,
  isAction,
  evaluate,
  runCommand,
  prompt,
  isClosed,
  hints,
  Workbench: LessonFWorkbench,
  replay: (input) => replayProgress(input),
  ticket: () => ({
    id: 'INC-2026-0231',
    title: 'Sáng nay mất mạng trong rack R01',
    description: 'Tối qua nhóm khác vào rack R01 dời dây mạng rồi về. Sáng nay người dùng báo không mở được file chung, web nội bộ và ứng dụng APP03; giám sát có thể còn cảnh báo khác. Tìm nguyên nhân từng chỗ, sửa về đúng hồ sơ đấu nối và đừng làm gián đoạn máy đang chạy tốt.',
    meta: [
      { label: 'Rack', value: 'R01 · cụm server Nebula đang chạy' },
      { label: 'Giám sát', value: 'Gõ nms trên terminal' },
      { label: 'Hồ sơ đấu nối', value: 'Xem tab Hồ sơ' },
      { label: 'Bàn giao', value: 'Cấu hình switch phải được lưu; dây thay mới phải có nhãn' },
    ],
  }),
};

export * from './engine';
export * from './types';
export * from './scenario';
export { default as scenario } from './scenario';
