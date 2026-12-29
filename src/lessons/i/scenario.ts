import type { BmcPage, Dimm, LogEntry, MemoryReport, Server, ServerId, SlotId, SlotReport, State } from './types';

export interface ServerRecord { id: ServerId; name: string; hostname: string; model: string; serial: string; units: string; ip: string; bmcIp: string; share: number }

export const serverRecords: Record<ServerId, ServerRecord> = {
  app05: { id: 'app05', name: 'SRV-APP05', hostname: 'srv-app05', model: 'Nebula N2', serial: 'NBN2-7F31', units: 'R02 U7–U8', ip: '10.20.30.65', bmcIp: '10.20.40.65', share: 42 },
  app06: { id: 'app06', name: 'SRV-APP06', hostname: 'srv-app06', model: 'Nebula N2', serial: 'NBN2-7F38', units: 'R02 U5–U6', ip: '10.20.30.66', bmcIp: '10.20.40.66', share: 48 },
};
export const serverIds: ServerId[] = ['app05', 'app06'];
export const TOTAL_SESSIONS = 90;
export const LAPTOP_IP = '10.20.30.10';

/** Slot order of the BMC page and dmidecode. */
export const slotIds: SlotId[] = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8'];
export const whiteSlots: SlotId[] = ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4'];
/** Physical order on the board, left to right from the front of the rack; the CPU sits after the fourth slot. */
export const boardOrder: Record<'A' | 'B', SlotId[]> = {
  A: ['A5', 'A1', 'A6', 'A2', 'A3', 'A7', 'A4', 'A8'],
  B: ['B5', 'B1', 'B6', 'B2', 'B3', 'B7', 'B4', 'B8'],
};
export const RECORDED_PART = 'NB-M32R';
export const RECORDED_GB = 256;
export const FAULTY_DIMM = 'dimm-a3';

/** The white slot on the channel of a black slot, or null for a white one. */
export function whiteSibling(slot: SlotId): SlotId | null {
  const number = Number(slot[1]);
  return number > 4 ? `${slot[0]}${number - 4}` as SlotId : null;
}

export const bmcPageNames: Record<BmcPage, string> = { overview: 'Tổng quan', log: 'Nhật ký', memory: 'Bộ nhớ', power: 'Nguồn' };

const recorded = { partNumber: RECORDED_PART, label: 'NB-M32R · 32 GB 2Rx4 DDR4-3200 RDIMM', sizeGb: 32, generation: 'DDR4', kind: 'RDIMM', speed: 3200, ranks: 2 } as const;

function startingDimms(): Dimm[] {
  return [
    ...whiteSlots.map((slot): Dimm => ({ ...recorded, label: `NB-M32R · từ khe ${slot}`, id: `dimm-${slot.toLowerCase()}`, faulty: slot === 'A3', place: { type: 'slot', slot, locked: true } })),
    { ...recorded, id: 'new-r32', faulty: false, place: { type: 'table' } },
    { id: 'new-l32', partNumber: 'NB-M32L', label: 'NB-M32L · 32 GB 4DRx4 DDR4-3200 LRDIMM', sizeGb: 32, generation: 'DDR4', kind: 'LRDIMM', speed: 3200, ranks: 8, faulty: false, place: { type: 'table' } },
    { id: 'new-r16', partNumber: 'NB-M16R', label: 'NB-M16R · 16 GB 1Rx4 DDR4-2933 RDIMM', sizeGb: 16, generation: 'DDR4', kind: 'RDIMM', speed: 2933, ranks: 1, faulty: false, place: { type: 'table' } },
    { id: 'new-d5', partNumber: 'NB-M32D5', label: 'NB-M32D5 · 32 GB 2Rx8 DDR5-4800 RDIMM', sizeGb: 32, generation: 'DDR5', kind: 'RDIMM', speed: 4800, ranks: 2, faulty: false, place: { type: 'table' } },
  ];
}

export function reportedDimm({ id, partNumber, sizeGb, generation, kind, speed, ranks }: Dimm): NonNullable<SlotReport['dimm']> {
  return { id, partNumber, sizeGb, generation, kind, speed, ranks };
}

function startingMemory(prefix: string, disabled: SlotId | null): MemoryReport {
  const slots = Object.fromEntries(slotIds.map((slot): [SlotId, SlotReport] => {
    if (!whiteSlots.includes(slot)) return [slot, { status: 'empty', dimm: null }];
    const { label: _label, ...dimm } = recorded;
    return [slot, { status: slot === disabled ? 'disabled' : 'ok', dimm: { id: `${prefix}${slot.toLowerCase()}`, ...dimm } }];
  })) as Record<SlotId, SlotReport>;
  return {
    slots,
    totalGb: disabled ? RECORDED_GB - 32 : RECORDED_GB,
    speed: 3200,
    layout: whiteSlots.map((slot) => `${slot}:${prefix}${slot.toLowerCase()}`).join(','),
  };
}

const entry = (at: string, level: LogEntry['level'], text: string, open = false): LogEntry => ({ at, level, text, open });

function startingServers(): Record<ServerId, Server> {
  return {
    app05: {
      power: 'running', cords: { 1: true, 2: true }, locator: false, inPool: true, sessions: serverRecords.app05.share, osSince: -343,
      memory: startingMemory('dimm-', 'A3'),
      log: [
        entry('2026-11-04 02:10', 'warning', 'DIMM B2: số lỗi ECC tự sửa được vượt ngưỡng.'),
        entry('2026-11-04 22:05', 'info', 'DIMM B2: tự sửa lúc khởi động thành công.'),
        entry('2026-12-13 23:41', 'warning', 'DIMM A3: số lỗi ECC tự sửa được vượt ngưỡng.', true),
        entry('2026-12-16 03:12', 'critical', 'DIMM A3: lỗi nhiều bit, không sửa được.', true),
        entry('2026-12-16 03:12', 'critical', 'Hệ thống khởi động lại vì lỗi bộ nhớ.', true),
        entry('2026-12-16 03:16', 'critical', 'DIMM A3: tự sửa lúc khởi động không thành công, thanh RAM đã bị tắt.', true),
        entry('2026-12-16 03:17', 'info', 'Hệ điều hành đã khởi động.'),
      ],
    },
    app06: {
      power: 'running', cords: { 1: true, 2: true }, locator: false, inPool: true, sessions: serverRecords.app06.share, osSince: -(56 * 1440 + 646),
      memory: startingMemory('app06-', null),
      log: [entry('2026-10-20 22:14', 'info', 'Hệ điều hành đã khởi động.')],
    },
  };
}

export function createState(): State {
  return {
    minutes: 0,
    servers: startingServers(),
    railOut: false,
    lidOn: true,
    shroudOn: true,
    strapOn: false,
    dimms: Object.fromEntries(startingDimms().map((dimm) => [dimm.id, dimm])),
    shell: 'laptop',
    bmc: null,
    facts: { readLog: false, readSlots: false, diagnosedBeforeStop: null, memoryChecked: false, joinedChecked: false, app06Stopped: false },
    incidents: [],
    ticket: { status: 'open', note: '' },
  };
}

/** Simulated clock: 2026-12-16 09:00 plus `minutes`. */
export function clock(minutes: number): { date: string; time: string; stamp: string } {
  const two = (value: number) => String(value).padStart(2, '0');
  const total = 9 * 60 + minutes;
  const date = `2026-12-${two(16 + Math.floor(total / 1440))}`;
  const time = `${two(Math.floor(total / 60) % 24)}:${two(total % 60)}`;
  return { date, time, stamp: `${date} ${time}` };
}
