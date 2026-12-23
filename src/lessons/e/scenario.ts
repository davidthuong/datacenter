import type { Part, Scenario } from './types';

const psu = (id: string, label: string, location: Part['location'], watts: number, failed = false): Part => ({
  id, kind: 'psu', label, location, watts, failed, status: failed ? 'failed' : 'installed',
});

const drive = (id: string, label: string, location: Part['location'], capacityGb: number, status: Part['status'], failed = false): Part => ({
  id, kind: 'drive', label, location, capacityGb, interface: 'SAS', failed, status,
});

export const defaultScenario: Scenario = {
  id: 'lesson-e-hot-maintenance',
  ticket: {
    id: 'INC-2026-0217',
    title: 'SRV-DB01 mất dự phòng nguồn và array degraded',
    description: 'Giám sát báo SRV-DB01 mất dự phòng nguồn và mảng đĩa bị degraded. Tự tìm linh kiện hỏng, thay khi máy vẫn chạy, rồi đóng phiếu.',
  },
  server: { id: 'srv-db01', name: 'SRV-DB01', manufacturer: 'Nebula', rack: 'R01', rackUnits: 'U5–U6' },
  array: { name: 'DATA', level: 'RAID 5', memberBays: [0, 1, 2, 3, 4, 5, 6, 7], minimumCapacityGb: 1200, rebuildDurationMinutes: 60 },
  parts: [
    psu('psu-a', 'NB-PS750 · từ khoang PSU1', { type: 'psu-slot', slot: 1 }, 750),
    psu('psu-old', 'NB-PS750 · từ khoang PSU2', { type: 'psu-slot', slot: 2 }, 750, true),
    psu('psu-750', 'NB-PS750 (750 W) · từ kho', { type: 'table' }, 750),
    psu('psu-500', 'NB-PS500 (500 W) · từ kho', { type: 'table' }, 500),
    ...Array.from({ length: 8 }, (_, bay) => drive(`drive-${bay}`, `SAS 1.2 TB · khay ${bay}`, { type: 'bay', bay }, 1200, bay === 5 ? 'failed' : 'online', bay === 5)),
    drive('drive-new', 'SAS 1.2 TB · từ kho', { type: 'table' }, 1200, 'available'),
    drive('drive-small', 'SAS 900 GB · từ kho', { type: 'table' }, 900, 'available'),
  ],
};

export const scenario = defaultScenario;
export default defaultScenario;
