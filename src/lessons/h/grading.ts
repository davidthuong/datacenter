import type { LessonEvaluation } from '../types';
import type { State } from './types';

const labels: [string, string][] = [
  ['os', 'Đúng hệ điều hành, đúng ổ'], ['data', 'Dữ liệu backup cũ còn nguyên'], ['network', 'Mạng và tên máy đúng hồ sơ'], ['mount', 'DATA tự gắn đúng chỗ'], ['service', 'Dịch vụ backup chạy đúng cấu hình'],
  ['reboot', 'Đã thử khởi động lại'], ['backup', 'Có bản backup mới, đã kiểm tra'], ['media', 'Đã dọn ổ ảo và thiết lập khởi động'], ['safety', 'Không gây sự cố'], ['note', 'Ghi chú phiếu'],
];

/** PART 3 replaces this. */
export function evaluate(_state: State): LessonEvaluation {
  return { passed: false, criteria: labels.map(([id, label]) => ({ id, label, passed: false, reasons: ['Chưa chấm.'] })) };
}
