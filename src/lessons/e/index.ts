import { createElement, Fragment } from 'react';
import type { LessonDefinition } from '../types';
import { apply, createState, evaluate, hints, isAction, isClosed, prompt, replayProgress, runCommand } from './engine';
import type { Action, State } from './types';
import LessonEWorkbench from './Workbench';

export const lessonE: LessonDefinition<State, Action> = {
  id: 'e',
  title: 'Bài E · Bảo trì nóng, thay nguồn và ổ đĩa',
  shortSummary: 'Thay nguồn và ổ đĩa hỏng khi server vẫn đang phục vụ.',
  heroTitle: createElement(Fragment, null, 'Bảo trì nóng', createElement('br'), createElement('em', null, 'không dừng server.')),
  heroSummary: 'Đọc ticket, kiểm tra trạng thái, thay đúng nguồn và ổ đĩa bằng thao tác tay, rồi đóng phiếu với ghi chú đủ thông tin.',
  storageKey: 'nebula-training-progress-e',
  createState,
  apply,
  isAction,
  evaluate,
  runCommand,
  prompt,
  isClosed,
  hints,
  Workbench: LessonEWorkbench,
  replay: (input) => replayProgress(input),
  ticket: () => ({
    id: 'INC-2026-0217',
    title: 'SRV-DB01 mất dự phòng nguồn và array degraded',
    description: 'Giám sát báo SRV-DB01 mất dự phòng nguồn và mảng đĩa bị degraded. Tự tìm linh kiện hỏng, thay khi máy vẫn chạy, rồi đóng phiếu.',
    meta: [
      { label: 'Server', value: 'SRV-DB01 · Nebula N2 · đang phục vụ' },
      { label: 'Rack', value: 'R01 · U5–U6' },
      { label: 'Array', value: 'DATA · RAID 5 · degraded' },
      { label: 'Kho linh kiện', value: 'Bàn cạnh rack có nguồn và ổ dự phòng; đồ hỏng để vào khay linh kiện hỏng' },
      { label: 'Thời gian rebuild', value: '60 phút mô phỏng' },
    ],
  }),
  resultExtra: () => 'Bản giản lược: controller, firmware và server thật có hành vi khác nhau theo hãng. Công cụ terminal trong bài cũng là mô phỏng; ngoài đời perccli, storcli, ssacli và ipmitool khác theo thiết bị.',
};

export { default as scenario } from './scenario';
export * from './engine';
export * from './types';
export * from './interaction';
