import type { LessonCriterion, LessonEvaluation } from '../types';
import type { State } from './types';
import { fstabFaults, networkMistakes, sameClients } from './checks';
import { BACKUP_CONFIG, backupRecord, snapshotsOf } from './scenario';
import { dataAtBackupPath } from './system';

const NOT_RUNNING = 'SRV-BACKUP01 chưa chạy hệ điều hành vừa cài.';
const all = BACKUP_CONFIG.clients.length;

/** A criterion passes when nothing is missing. */
function criterion(id: string, label: string, missing: string[], passed: string): LessonCriterion {
  return { id, label, passed: !missing.length, reasons: missing.length ? missing : [passed] };
}

const runningSystem = (state: State) => (state.screen === 'os' ? state.system : null);

function osFaults(state: State): string[] {
  const { system } = state;
  if (!system) return ['Máy chưa có hệ điều hành nào khởi động được.'];
  const faults: string[] = [];
  if (system.version !== '12.4') faults.push(`Máy có Nebula Linux ${system.version}, hồ sơ ghi 12.4.`);
  if (system.volume !== 'os') faults.push('Hệ điều hành nằm trên VD 0 (DATA), không phải VD 1 (OS).');
  if (state.screen !== 'os') faults.push(state.screen === 'off' ? 'Máy đang tắt.' : 'Máy không chạy hệ điều hành từ ổ đĩa.');
  return faults;
}

function dataFaults(state: State): string[] {
  const left = state.data.repositories['/repo']?.oldSnapshots ?? 0;
  return left === 42 ? [] : [`Còn ${left}/42 bản backup cũ trên DATA. Dữ liệu này không lấy lại được trong bài.`];
}

function networkFaults(state: State): string[] {
  if (!state.system) return ['Chưa có hệ điều hành để đặt mạng.'];
  return networkMistakes(state.system.network).map(({ label, actual, expected }) => `${label} đang là ${actual}, hồ sơ ghi ${expected}.`);
}

function mountFaults(state: State): string[] {
  const system = runningSystem(state);
  if (!system) return [NOT_RUNNING];
  const top = system.mounts.filter((mount) => mount.target === backupRecord.dataMount).at(-1);
  const faults = fstabFaults(state).map((item) => item.reason);
  if (!dataAtBackupPath(state)) faults.unshift(top ? `Đang gắn ở ${backupRecord.dataMount} là một phân vùng khác, không phải DATA.` : `DATA chưa được gắn tại ${backupRecord.dataMount}.`);
  else if (top?.readOnly) faults.unshift(`DATA đang gắn chỉ đọc tại ${backupRecord.dataMount}.`);
  return faults;
}

function serviceFaults(state: State): string[] {
  const system = runningSystem(state);
  if (!system) return [NOT_RUNNING];
  const { installed, enabled, status, loaded, failure } = system.service;
  if (!installed) return ['Chưa cài gói nebula-backup.'];
  const faults: string[] = [];
  if (status === 'failed') faults.push(`Dịch vụ không khởi động được: ${failure}.`);
  if (status === 'inactive') faults.push('Dịch vụ nebula-backup không chạy.');
  if (loaded?.volume === 'os') faults.push(`Kho đang dùng ${loaded.repo} nằm trên ổ hệ điều hành, không nằm trên DATA.`);
  else if (loaded && loaded.repositoryPath !== '/repo') faults.push(`Kho đang dùng ${loaded.repo} không phải kho cũ ${BACKUP_CONFIG.repo}.`);
  if (loaded && loaded.schedule !== BACKUP_CONFIG.schedule) faults.push(`Lịch đang chạy là ${loaded.schedule}, hồ sơ ghi ${BACKUP_CONFIG.schedule}.`);
  if (loaded && !sameClients(loaded.clients)) faults.push(`Dịch vụ đang backup ${loaded.clients.length ? loaded.clients.join(', ') : '0 máy'}, hồ sơ ghi ${BACKUP_CONFIG.clients.join(', ')}.`);
  if (!enabled) faults.push('Dịch vụ chưa được bật cùng máy (enable).');
  return faults;
}

function rebootFaults(state: State): string[] {
  const system = runningSystem(state);
  if (!system?.lastBoot) return [NOT_RUNNING];
  if (system.configChangedSinceBoot) return ['Cấu hình đã đổi sau lần khởi động gần nhất, chưa khởi động lại để thử.'];
  const faults: string[] = [];
  if (!system.lastBoot.dataAtBackupPath) faults.push('Ở lần khởi động gần nhất DATA không tự gắn.');
  if (!system.lastBoot.serviceActive) faults.push('Ở lần khởi động gần nhất nebula-backup không tự chạy.');
  if (!system.checkedSinceBoot) faults.push('Chưa xem lại kho bằng nebula-backup status hoặc snapshots sau lần khởi động gần nhất.');
  return faults;
}

function backupFaults(state: State): string[] {
  const repository = state.data.repositories['/repo'];
  if (!repository) return ['Kho cũ trên DATA không còn.'];
  const total = snapshotsOf(repository).length;
  const made = repository.newSnapshots.map((snapshot) => snapshot.clients);
  const faults: string[] = [];
  if (!made.includes(all)) faults.push(made.length ? `Bản backup mới trên DATA chỉ có ${Math.max(...made)}/${all} máy.` : 'Kho trên DATA chưa có bản backup mới nào.');
  if (!made.length && Object.values(state.system?.repositories ?? {}).some((item) => item.newSnapshots.length)) faults.push('Bản backup mới đang nằm trong kho trên ổ hệ điều hành.');
  if (repository.checkedAt !== total) faults.push('Chưa chạy nebula-backup check trên kho DATA sau bản mới nhất.');
  return faults;
}

function mediaFaults(state: State): string[] {
  const faults: string[] = [];
  if (state.media) faults.push(`Ổ ảo vẫn gắn ${state.media}.`);
  if (state.boot !== 'disk') faults.push(`Mục Khởi động vẫn để CD ảo ${state.boot === 'cdrom-once' ? 'một lần' : 'luôn luôn'}.`);
  return faults;
}

const withoutAccents = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

function noteFaults(state: State): string[] {
  if (state.ticket.status !== 'closed') return ['Phiếu chưa đóng.'];
  const text = state.ticket.notes.normalize('NFC').toLowerCase();
  const plain = withoutAccents(text);
  const faults: string[] = [];
  if (!/(^|[^\d.])12\.4(?!\d)/.test(plain)) faults.push('Ghi chú chưa nêu bản hệ điều hành đã cài (12.4).');
  // "mang" without accents may also mean the network, so only the accented word counts on its own.
  if (!/mảng/.test(text) && !/\bdata\b|\bvd ?0\b|du lieu|ban backup|backup cu\b|kho (backup|cu)\b|mang backup/.test(plain)) faults.push('Ghi chú chưa nhắc tới dữ liệu backup cũ hoặc mảng DATA.');
  return faults;
}

export function evaluate(state: State): LessonEvaluation {
  const criteria = [
    criterion('os', 'Đúng hệ điều hành, đúng ổ', osFaults(state), 'Nebula Linux 12.4 đang chạy từ VD 1.'),
    criterion('data', 'Dữ liệu backup cũ còn nguyên', dataFaults(state), 'Đủ 42 bản backup cũ trên DATA.'),
    criterion('network', 'Mạng và tên máy đúng hồ sơ', networkFaults(state), 'Cổng, IP, prefix, gateway, DNS và tên máy đều đúng.'),
    criterion('mount', 'DATA tự gắn đúng chỗ', mountFaults(state), `DATA gắn tại ${backupRecord.dataMount} bằng dòng fstab không phụ thuộc tên ổ.`),
    criterion('service', 'Dịch vụ backup đúng cấu hình', serviceFaults(state), 'nebula-backup chạy với kho trên DATA, đủ sáu máy, lịch 02:00, bật cùng máy.'),
    criterion('reboot', 'Đã thử khởi động lại', rebootFaults(state), 'Sau thay đổi cuối cùng, máy tự lên đủ và bạn đã xem lại kho.'),
    criterion('backup', 'Có bản backup mới đã kiểm tra', backupFaults(state), 'Kho trên DATA có bản mới đủ sáu máy và đã check.'),
    criterion('media', 'Đã trả lại ổ ảo và thứ tự khởi động', mediaFaults(state), 'Ổ ảo trống, máy khởi động từ ổ đĩa.'),
    criterion('safety', 'Không gây sự cố', state.incidents.map((incident) => incident.message), 'Không có sự cố nào.'),
    criterion('note', 'Phiếu đã đóng, ghi chú đủ ý', noteFaults(state), 'Ghi chú có bản hệ điều hành và tình trạng dữ liệu backup.'),
  ];
  return { passed: criteria.every((item) => item.passed), criteria };
}
