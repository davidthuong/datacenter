import { createElement, Fragment } from 'react';
import type { LessonDefinition } from '../types';
import { apply, createState, isAction, isClosed, prompt, replayProgress, runCommand } from './engine';
import { evaluate } from './grading';
import { hints } from './hints';
import type { Action, State } from './types';
import LessonIWorkbench from './Workbench';

export const lessonI: LessonDefinition<State, Action> = {
  id: 'i',
  title: 'Bài I · Server tự khởi động lại trong đêm',
  shortSummary: 'Đọc nhật ký BMC, rút server khỏi cụm web, mở nắp thay đúng linh kiện hỏng.',
  heroTitle: createElement(Fragment, null, 'Server tự khởi động', createElement('br'), createElement('em', null, 'lại trong đêm.')),
  heroSummary: 'Tìm nguyên nhân từ nhật ký phần cứng, tắt máy mà khách không bị ngắt, mở nắp thay đúng linh kiện rồi đưa máy phục vụ lại.',
  storageKey: 'nebula-training-progress-i',
  createState,
  apply,
  isAction,
  evaluate,
  runCommand,
  prompt,
  isClosed,
  hints,
  Workbench: LessonIWorkbench,
  replay: replayProgress,
  ticket: () => ({
    id: 'INC-2026-0268',
    title: 'SRV-APP05 tự khởi động lại lúc 03:12',
    description: 'Đêm qua SRV-APP05 tự khởi động lại, đèn tình trạng đang hổ phách. Máy vẫn chạy và phục vụ web cùng SRV-APP06. Tìm nguyên nhân, thay linh kiện hỏng rồi đưa máy phục vụ lại.',
    meta: [
      { label: 'Vị trí', value: 'Rack R02 · U7–U8 · cùng rack với SRV-APP06' },
      { label: 'Được phép', value: 'Tắt SRV-APP05 trong giờ làm việc' },
      { label: 'Yêu cầu', value: 'Dịch vụ web không gián đoạn, không ngắt khách đang dùng' },
      { label: 'Kho linh kiện', value: 'Bàn cạnh rack; đồ hỏng để vào khay linh kiện hỏng' },
    ],
  }),
  resultExtra: () => 'Mô hình giản lược. Quy tắc lắp RAM, cách máy tự sửa lỗi và tên thông báo khác nhau theo hãng và đời máy. Ngoài đời, trước khi thay nên hỏi hãng về bảo hành và cập nhật firmware theo khuyến cáo của hãng.',
};
