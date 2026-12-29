import { createElement, Fragment } from 'react';
import type { LessonDefinition } from '../types';
import { apply, createState, evaluate, hints, isAction, isClosed, prompt, replayProgress, runCommand } from './engine';
import type { Action, State } from './types';
import LessonHWorkbench from './Workbench';

export const lessonH: LessonDefinition<State, Action> = {
  id: 'h',
  title: 'Bài H · Cài lại server từ xa',
  shortSummary: 'Cài lại SRV-BACKUP01 qua BMC, giữ nguyên DATA và đưa dịch vụ backup chạy lại.',
  heroTitle: createElement(Fragment, null, 'Cài lại server', createElement('br'), createElement('em', null, 'từ xa.')),
  heroSummary: 'Từ văn phòng, đối chiếu hồ sơ và cài lại server qua BMC để kịp lịch backup 02:00 đêm nay.',
  storageKey: 'nebula-training-progress-h',
  createState,
  apply,
  isAction,
  evaluate,
  runCommand,
  prompt,
  isClosed,
  hints,
  Workbench: LessonHWorkbench,
  replay: replayProgress,
  ticket: () => ({
    id: 'REQ-2026-0252',
    title: 'Cài lại SRV-BACKUP01 từ xa',
    description: 'Sáng nay SRV-BACKUP01 không khởi động được vì hỏng cả hai ổ hệ điều hành. Đồng nghiệp ở datacenter đã thay hai ổ và tạo lại RAID 1, hiện đang trống. Bạn đang ở văn phòng: cài lại máy theo hồ sơ và đưa dịch vụ backup chạy lại trước 02:00 đêm nay.',
    meta: [
      { label: 'Dữ liệu', value: 'Giữ nguyên các bản backup cũ trên mảng DATA' },
      { label: 'Hệ điều hành', value: 'Cài đúng bản và cấu hình trong hồ sơ' },
      { label: 'Sau khởi động lại', value: 'Máy tự lên đủ dịch vụ' },
    ],
  }),
  resultExtra: () => 'Mô hình giản lược: cài đặt, tải và khởi động xong ngay theo đồng hồ mô phỏng. BMC, trình cài và nebula-backup là sản phẩm hư cấu; hành vi ngoài đời khác nhau theo hãng. Ngoài đời tên sda/sdb không đổi đều đặn, nhưng cũng không được bảo đảm giữ nguyên.',
};

export * from './engine';
export * from './types';
