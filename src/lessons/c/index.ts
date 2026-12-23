import { createElement, Fragment } from 'react';
import type { LessonDefinition } from '../types';
import { apply, createState, evaluate, hints, isAction, isClosed, prompt, replayProgress, runCommand } from './engine';
import type { Action, State } from './types';
import LessonCWorkbench from './Workbench';
import { labelOptions, railInstructions, serverLabelOptions } from './scenario';

export const lessonC: LessonDefinition<State, Action> = {
  id: 'c',
  title: 'Bài C · Lắp server mới vào rack',
  shortSummary: 'Lắp ray, cấp nguồn, nối mạng và ghi nhãn đúng phiếu.',
  heroTitle: createElement(Fragment, null, 'Lắp server mới', createElement('br'), createElement('em', null, 'vào rack.')),
  heroSummary: 'Đọc phiếu thay đổi, thao tác trên rack và chứng minh kết nối vật lý trước khi đóng ticket.',
  storageKey: 'nebula-training-progress-c',
  createState,
  apply,
  isAction,
  evaluate,
  runCommand,
  prompt,
  isClosed,
  hints,
  Workbench: LessonCWorkbench,
  replay: (input) => replayProgress(input),
  ticket: () => ({
    id: 'CHG-2026-0117',
    title: 'Lắp SRV-APP02 vào rack R01',
    description: 'Thực hiện thay đổi phần cứng theo phiếu, kiểm tra nguồn và kết nối mạng trước khi bàn giao.',
    meta: [
      { label: 'Vị trí', value: 'U14–U15 (đánh số từ dưới lên)' },
      { label: 'Nguồn', value: 'PSU1 → PDU A ổ 7 · PSU2 → PDU B ổ 7' },
      { label: 'Cổng quản trị (BMC)', value: '→ SW-MGMT cổng 12' },
      { label: 'Cổng dữ liệu NIC1', value: '→ SW-CORE cổng 24' },
      { label: 'IP BMC', value: '10.20.99.42/24 · gateway 10.20.99.1 · VLAN 99' },
      { label: 'IP dữ liệu', value: '10.20.30.42/24 · gateway 10.20.30.1 · VLAN 30' },
      { label: 'Nhãn cáp', value: 'SRV-APP02:<cổng server> > <thiết bị>:<cổng>' },
      { label: 'Nhãn tên', value: 'SRV-APP02' },
      { label: 'Tờ hướng dẫn ray', value: railInstructions.join(' ') },
    ],
  }),
};

export { labelOptions, serverLabelOptions };
export { default as scenario } from './scenario';
export * from './engine';
export * from './types';
