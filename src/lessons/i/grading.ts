import type { LessonCriterion, LessonEvaluation } from '../types';
import { layoutFaults, startSawLayout } from './checks';
import { poolStatus, serverHealth } from './engine';
import { FAULTY_DIMM, RECORDED_GB, serverIds, serverRecords } from './scenario';
import type { IncidentCode, State } from './types';

/** A criterion passes when nothing is missing. */
function criterion(id: string, label: string, missing: string[], passed: string): LessonCriterion {
  return { id, label, passed: !missing.length, reasons: missing.length ? missing : [passed] };
}

const incidents = (state: State, ...codes: IncidentCode[]): string[] => [...new Set(state.incidents.filter((item) => codes.includes(item.code)).map((item) => item.message))];

function diagnoseFaults({ facts }: State): string[] {
  if (facts.diagnosedBeforeStop) return [];
  if (facts.diagnosedBeforeStop === null) {
    if (facts.readLog && facts.readSlots) return [];
    return [`Chưa đọc ${[facts.readLog ? '' : 'nhật ký BMC', facts.readSlots ? '' : 'tình trạng từng khe RAM'].filter(Boolean).join(' và ')} của SRV-APP05.`];
  }
  return ['Lúc SRV-APP05 ngừng chạy lần đầu, bạn chưa đọc đủ nhật ký BMC và tình trạng từng khe RAM.'];
}

function memoryFaults(state: State): string[] {
  const faults = layoutFaults(state);
  if (!faults.length && !startSawLayout(state)) faults.push('Máy chưa khởi động lại để nhận cách bố trí RAM hiện tại.');
  return faults;
}

function closedUpFaults(state: State): string[] {
  const { cords } = state.servers.app05;
  const faults = incidents(state, 'no-shroud', 'open-run');
  if (!state.shroudOn) faults.push('Tấm dẫn gió chưa được đặt lại.');
  if (!state.lidOn) faults.push('Nắp máy chưa đậy.');
  if (state.railOut) faults.push('Máy vẫn đang kéo ra khỏi rack.');
  for (const psu of [1, 2] as const) if (!cords[psu]) faults.push(`Dây nguồn PSU${psu} chưa cắm lại.`);
  return faults;
}

function verifiedFaults(state: State): string[] {
  const status = poolStatus(state, 'app05');
  if (status === 'DOWN') return ['SRV-APP05 không chạy.'];
  if (status !== 'ACTIVE') return ['SRV-APP05 chưa được đưa lại vào cụm web.'];
  return state.facts.joinedChecked ? [] : [`SRV-APP05 vào lại cụm web khi bạn chưa xem lại là máy nhận đủ ${RECORDED_GB} GB RAM.`];
}

function logFaults(state: State): string[] {
  const faults: string[] = [];
  const waiting = state.servers.app05.log.filter((entry) => entry.open).length;
  if (waiting) faults.push(`Nhật ký BMC của SRV-APP05 còn ${waiting} mục chờ xử lý.`);
  else if (serverHealth(state, 'app05') !== 'ok') faults.push('BMC của SRV-APP05 vẫn báo tình trạng chưa tốt.');
  for (const id of serverIds) if (state.servers[id].locator) faults.push(`Đèn định vị của ${serverRecords[id].name} vẫn bật.`);
  return faults;
}

function faultyPartFaults(state: State): string[] {
  const inBin = Object.values(state.dimms).filter((dimm) => dimm.place.type === 'faulty-bin');
  const faults = inBin.some((dimm) => dimm.id === FAULTY_DIMM) ? [] : ['Thanh RAM hỏng chưa nằm trong khay linh kiện hỏng.'];
  if (inBin.some((dimm) => dimm.id !== FAULTY_DIMM)) faults.push('Trong khay linh kiện hỏng có thanh RAM còn tốt.');
  return faults;
}

function otherServerFaults(state: State): string[] {
  const { cords } = state.servers.app06;
  const faults = incidents(state, 'wrong-cord');
  if (state.facts.app06Stopped) faults.push('SRV-APP06 đã bị ngừng trong lúc làm.');
  if (!cords[1] || !cords[2]) faults.push('SRV-APP06 đang thiếu dây nguồn.');
  if (poolStatus(state, 'app06') !== 'ACTIVE') faults.push('SRV-APP06 không còn nhận phiên trong cụm web.');
  return faults;
}

export function noteFaults(note: string): string[] {
  const text = note.normalize('NFC').toLowerCase();
  const faults: string[] = [];
  if (!/(?<![\p{L}\d])a3(?![\p{L}\d])/u.test(text)) faults.push('Ghi chú chưa nêu khe đã thay linh kiện.');
  if (!/(?<![\p{L}\d])(ram|dimm)(?![\p{L}])|bộ nhớ|bo nho/u.test(text)) faults.push('Ghi chú chưa nêu loại linh kiện đã thay.');
  return faults;
}

export function evaluate(state: State): LessonEvaluation {
  const criteria = [
    criterion('diagnose', 'Tìm nguyên nhân trước khi tắt máy', diagnoseFaults(state), 'Đã đọc nhật ký BMC và tình trạng từng khe RAM trước khi tắt.'),
    criterion('drain', 'Dịch vụ web không gián đoạn', incidents(state, 'users-cut', 'service-down'), 'Không phiên nào bị cắt, lúc nào cũng có máy nhận phiên.'),
    criterion('shutdown', 'Tắt đúng cách, hết điện mới mở', incidents(state, 'dirty-off', 'lid-live', 'dimm-live'), 'Hệ điều hành tắt xong, rút đủ dây nguồn rồi mới mở nắp.'),
    criterion('esd', 'Chống tĩnh điện khi cầm RAM', incidents(state, 'no-esd'), 'Luôn đeo vòng khi chạm vào thanh RAM.'),
    criterion('memory', 'RAM đúng hồ sơ', memoryFaults(state), `Tám thanh NB-M32R đúng khe, máy nhận đủ ${RECORDED_GB} GB.`),
    criterion('closed-up', 'Lắp lại máy đầy đủ', closedUpFaults(state), 'Tấm dẫn gió, nắp, ray và hai dây nguồn đều về chỗ cũ trước khi chạy.'),
    criterion('verified', 'Kiểm tra rồi mới nhận khách', verifiedFaults(state), `Đã thấy đủ ${RECORDED_GB} GB trước khi SRV-APP05 vào lại cụm web.`),
    criterion('log', 'BMC sạch lỗi, đèn định vị tắt', logFaults(state), 'Không còn mục chờ xử lý, đèn định vị đã tắt.'),
    criterion('faulty-part', 'Cất riêng linh kiện hỏng', faultyPartFaults(state), 'Chỉ có thanh hỏng nằm trong khay linh kiện hỏng.'),
    criterion('other-server', 'Không đụng tới SRV-APP06', otherServerFaults(state), 'SRV-APP06 chạy suốt, đủ hai dây nguồn.'),
    criterion('note', 'Phiếu đã đóng, ghi chú đủ ý', state.ticket.status === 'closed' ? noteFaults(state.ticket.note) : ['Phiếu chưa đóng.'], 'Ghi chú có khe và loại linh kiện đã thay.'),
  ];
  return { passed: criteria.every((item) => item.passed), criteria };
}
