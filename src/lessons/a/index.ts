import { createElement, Fragment } from 'react';
import type { LessonDefinition } from '../types';
import { apply, createState, evaluate as evaluateRaid, isAction, replayProgress, runCommand } from './engine';
import type { Action, State } from './types';
import { raidDiskScenario } from './scenario';
import LessonAWorkbench from './Workbench';

export const lessonA: LessonDefinition<State, Action> = {
  id: 'a',
  title: 'Bài A · Ổ cứng hỏng trong RAID 5',
  shortSummary: 'Khôi phục array degraded, thay đúng ổ và hoàn tất ticket.',
  heroTitle: createElement(Fragment, null, 'Ổ cứng hỏng', createElement('br'), createElement('em', null, 'trong RAID 5.')),
  heroSummary: 'Một ca xử lý có hậu quả. Đọc ticket, kiểm tra dữ liệu, thay đúng ổ — rồi chứng minh bạn đã làm đủ.',
  heroReadout: (state) => ({ label: 'ĐỒNG HỒ MÔ PHỎNG', value: `${String(Math.floor(state.timeMinutes / 60)).padStart(2, '0')}:${String(state.timeMinutes % 60).padStart(2, '0')}`, detail: 'giờ mô phỏng' }),
  storageKey: 'nebula-training-progress',
  createState: () => createState(raidDiskScenario),
  apply,
  isAction,
  evaluate: (state) => {
    const result = evaluateRaid(state);
    const labels = { service: 'DỊCH VỤ', safety: 'AN TOÀN', record: 'HỒ SƠ' } as const;
    return { passed: result.passed, criteria: result.criteria.map((criterion) => ({ ...criterion, label: labels[criterion.id] })) };
  },
  runCommand,
  prompt: () => 'admin@srv-fs01:~$ ',
  isClosed: (state) => state.ticket.status === 'closed',
  hints: (state) => {
    if (state.hasPulledHealthyDrive) return ['Bạn đã rút một ổ lành; xem lại thao tác vừa làm.', 'Array có thể offline khi rút ổ thành viên đang online.', 'Làm lại bài và chỉ rút ổ FAILED ở khe 2 sau khi xem chi tiết và kiểm tra backup.'];
    if (state.ticket.status === 'closed') return ['Xem lại từng tiêu chí trên màn kết quả.', 'Đọc lý do của từng tiêu chí chưa đạt.', 'Làm lại bài và hoàn tất đúng các tiêu chí được đánh dấu.'];
    if (state.array.status === 'optimal') return ['Chuẩn bị đóng ticket sau khi dịch vụ đã ổn định.', 'Đối chiếu serial ổ hỏng với thông tin trong BMC hoặc terminal.', 'Nhập NEB-SAS-26A003, ghi chú xử lý, rồi đóng ticket.'];
    if (state.array.status === 'rebuilding') return ['Theo dõi tiến độ rebuild trong terminal hoặc chờ đủ thời gian mô phỏng.', 'Rebuild cần đủ 60 phút để array trở lại optimal.', 'Bấm “Chờ 15 phút” bốn lần, rồi nhập NEB-SAS-26A003 và ghi chú trước khi đóng ticket.'];
    if (state.slots[2]?.driveId === null) return ['Kiểm tra ổ thay thế trong kho linh kiện.', 'Chọn ổ SAS đủ 1.2 TB cho khe 2.', 'Lắp NEB-SP-26B101 vào khe 2 để bắt đầu rebuild.'];
    if (!state.backupChecked) return ['Bắt đầu bằng việc kiểm tra thông tin backup.', 'Mở backup trong BMC hoặc chạy backupctl status.', 'Kiểm tra backup trước khi rút ổ hỏng ở khe 2.'];
    if (!state.viewedSlots.includes(2)) return ['Xem chi tiết khe có trạng thái FAILED.', 'Khe 2 đang chứa ổ hỏng; hãy xem serial trước khi rút.', 'Mở khe 2 trong BMC hoặc chạy raidctl pd show 2, rồi mới rút ổ.'];
    return ['Tập trung vào khe đang FAILED và các bước thay thế.', 'Không rút ổ ONLINE; chỉ xử lý ổ FAILED.', 'Rút ổ hỏng khe 2, lắp spare SAS 1.2 TB, rồi theo dõi rebuild.'];
  },
  Workbench: LessonAWorkbench,
  replay: (input) => replayProgress(input, raidDiskScenario),
  ticket: (state) => ({
    id: state.scenario.ticket.id,
    title: state.scenario.ticket.title,
    description: state.scenario.ticket.description,
    meta: [
      { label: 'Đồng hồ mô phỏng', value: `${String(Math.floor(state.timeMinutes / 60)).padStart(2, '0')}:${String(state.timeMinutes % 60).padStart(2, '0')}` },
      { label: 'Array', value: `${state.scenario.array.name} · RAID 5` },
      { label: 'Tủ', value: `${state.scenario.server.rack} / ${state.scenario.server.rackUnits}` },
    ],
    fields: [
      { label: 'Serial ổ đã tháo', value: '', placeholder: 'Nhập từ BMC hoặc terminal' },
      { label: 'Ghi chú xử lý', value: '', placeholder: 'Mô tả thay ổ, rebuild và kiểm tra share', multiline: true },
    ],
  }),
  resultExtra: (state) => `${state.dataLoss ? `Đã từng rút ổ lành, nên cờ mất dữ liệu được giữ nguyên.${state.restoredToMinutes !== null ? ` Restore đưa dữ liệu về mốc ${String(Math.floor(state.restoredToMinutes / 60)).padStart(2, '0')}:${String(state.restoredToMinutes % 60).padStart(2, '0')}.` : ' Cần restore backup nếu đã làm array offline.'}` : ''} Ghi chú mô hình: ${state.scenario.simplificationNote}`,
};

export { default as scenario } from './scenario';
export * from './engine';
export * from './types';
