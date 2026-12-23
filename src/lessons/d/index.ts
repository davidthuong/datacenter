import { createElement, Fragment } from 'react';
import type { LessonDefinition } from '../types';
import { apply, createState, evaluate, hints, isAction, isClosed, prompt, replayProgress, runCommand } from './engine';
import type { Action, State } from './types';
import LessonDWorkbench from './Workbench';
import { railInstructions } from '../c/scenario';
import { cableLabelOptions, newServerLabelOptions, newServers, targetPlacements } from './scenario';

export const lessonD: LessonDefinition<State, Action> = {
  id: 'd',
  title: 'Bài D · Lắp một đợt bốn server',
  shortSummary: 'Lắp bốn server Nebula, nối đúng nguồn và mạng, rồi bàn giao ticket.',
  heroTitle: createElement(Fragment, null, 'Lắp bốn server mới', createElement('br'), createElement('em', null, 'vào rack.')),
  heroSummary: 'Tự tay dựng cơ khí, đi dây mặt sau, kiểm tra ping và hoàn thiện hồ sơ cho cả đợt thay đổi.',
  storageKey: 'nebula-training-progress-d',
  createState,
  apply,
  isAction,
  evaluate,
  runCommand,
  prompt,
  isClosed,
  hints,
  Workbench: LessonDWorkbench,
  replay: (input) => replayProgress(input),
  ticket: () => ({
    id: 'CHG-2026-0142',
    title: 'Lắp một đợt bốn server mới vào rack R01',
    description: 'Lắp bốn server Nebula, nối đúng bảng, bật máy, kiểm tra thông mạng, dán nhãn và đóng phiếu.',
    meta: [
      { label: 'Vị trí', value: Object.entries(targetPlacements).map(([id, u]) => `${newServers[id as keyof typeof newServers].name.split(' · ')[0]} U${u}–U${u + newServers[id as keyof typeof newServers].heightU - 1}`).join(' · ') },
      { label: 'Nguồn', value: 'PSU1 vào PDU A và PSU2 vào PDU B theo ổ 9, 10, 11, 12 của từng server' },
      { label: 'Mạng quản trị', value: 'BMC vào SW-MGMT cổng 15–18 theo từng dòng server · VLAN 99' },
      { label: 'Mạng dữ liệu', value: 'NIC1 vào SW-CORE cổng 12–15 theo từng dòng server · VLAN 30' },
      { label: 'Địa chỉ', value: 'IP BMC và IP dữ liệu đã đặt sẵn từ nhà máy; chỉ cần ping kiểm tra' },
      { label: 'Nhãn cáp', value: 'SRV-<tên>:<cổng server> > <thiết bị>:<cổng>' },
      { label: 'Nhãn tên', value: Object.values(newServers).map((server) => server.name.split(' · ')[0]).join(' · ') },
      { label: 'Tờ hướng dẫn ray', value: railInstructions.join(' ') },
      { label: 'Lựa chọn nhãn', value: `${Object.keys(cableLabelOptions).length} nhãn cáp và bốn nhóm nhãn tên; mỗi dây có lựa chọn sai gần giống.` },
    ],
  }),
};

export { cableLabelOptions, newServerLabelOptions };
export const ticket = () => lessonD.ticket!(lessonD.createState());
export const ticketData = ticket;
export { scenario as defaultScenario } from './scenario';
export * from './engine';
export * from './types';
export * from './scenario';
