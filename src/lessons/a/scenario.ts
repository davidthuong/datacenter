import type { Scenario } from './types';

export const raidDiskScenario: Scenario = {
  id: 'raid-disk-a',
  title: 'Bài A · Ổ cứng hỏng trong RAID 5',
  server: { name: 'SRV-FS01', manufacturer: 'Nebula', sizeU: 2, rack: 'R01', rackUnits: 'U10–U11', slotCount: 6 },
  startTimeMinutes: 9 * 60,
  array: { name: 'DATA', level: 'RAID 5', memberSlots: [0, 1, 2, 3], interface: 'SAS', minCapacityGb: 1200, rebuildDurationMinutes: 60 },
  drives: [
    { id: 'original-0', serial: 'NEB-SAS-26A001', capacityGb: 1200, interface: 'SAS', status: 'online', slot: 0 },
    { id: 'original-1', serial: 'NEB-SAS-26A002', capacityGb: 1200, interface: 'SAS', status: 'online', slot: 1 },
    { id: 'original-2', serial: 'NEB-SAS-26A003', capacityGb: 1200, interface: 'SAS', status: 'failed', slot: 2 },
    { id: 'original-3', serial: 'NEB-SAS-26A004', capacityGb: 1200, interface: 'SAS', status: 'online', slot: 3 },
    { id: 'spare-sas-1200', serial: 'NEB-SP-26B101', capacityGb: 1200, interface: 'SAS', status: 'available', slot: null },
    { id: 'spare-sas-900', serial: 'NEB-SP-26B102', capacityGb: 900, interface: 'SAS', status: 'available', slot: null },
    { id: 'spare-sata-1200', serial: 'NEB-SP-26B103', capacityGb: 1200, interface: 'SATA', status: 'available', slot: null },
  ],
  backup: { timeMinutes: 2 * 60, status: 'success' },
  ticket: {
    id: 'INC-2026-0042',
    title: 'Monitoring cảnh báo array trên SRV-FS01',
    description: 'Monitoring ghi nhận cảnh báo array lưu trữ trên SRV-FS01 (dịch vụ chia sẻ tệp). Người dùng vẫn truy cập được share. Vui lòng kiểm tra, khôi phục trạng thái bình thường và ghi serial ổ đã thay cùng kết quả xử lý vào ticket.',
  },
  initialLogs: [
    { timeMinutes: 8 * 60 + 56, message: 'Ổ tại khe 2 báo lỗi phần cứng; trạng thái failed.' },
    { timeMinutes: 8 * 60 + 56, message: 'Array DATA chuyển sang degraded. Share vẫn hoạt động.' },
  ],
  simplificationNote: 'Đây là mô phỏng RAID giản lược. Controller thật có thể cho import/force online và có hành vi khác nhau theo hãng.',
};

export default raidDiskScenario;
